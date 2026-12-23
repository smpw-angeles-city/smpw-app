// Storage interface over one DynamoDB table (keys pk + sk, index gsi1 on gsi1pk + gsi1sk, TTL on expiresAt).
//
//   pk            sk                              holds
//   CONFIG        settings                        booking rules
//   CONFIG        congregationContacts            numbers and e-mails from before congregations were stored; read
//                                                 once, when the CONG partition is first filled
//   CONG          <congregationId>                a congregation, with its number and e-mail
//   LOC           <locationId>                    a location, including its closed dates
//   USER          <userId>                        a person
//   EMAIL         <e-mail>                        userId: makes an address unique and is how sign-in finds the person
//   BOOKING       <date>#<loc>#<slot>#<userId>    a booking; gsi1pk UB#<userId> lists one person's bookings
//   SHIFT         <date>#<loc>#<slot>             n: how many are booked, so capacity holds under concurrent bookings
//   NOTIF#<user>  <createdAt>#<random>            a notification, expiring after 90 days
//   DEVICE#<user> <push token>                    a phone that receives this person's push notifications
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  BatchWriteCommand, DeleteCommand, DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand, TransactWriteCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb';

const NOTIFICATION_DAYS = 90;
const bookingSk = (b) => `${b.date}#${b.locationId}#${b.slot}#${b.userId}`;
const shiftSk = (b) => `${b.date}#${b.locationId}#${b.slot}`;
const cancelled = (e) => e.name === 'ConditionalCheckFailedException' ||
  (e.name === 'TransactionCanceledException' && e.CancellationReasons?.some((r) => r.Code === 'ConditionalCheckFailed'));

export function createDynamoRepo({ tableName: TableName, client }) {
  const doc = DynamoDBDocumentClient.from(client || new DynamoDBClient({}), { marshallOptions: { removeUndefinedValues: true } });
  const send = (Command, input) => doc.send(new Command({ TableName, ...input }));

  const get = async (pk, sk) => (await send(GetCommand, { Key: { pk, sk }, ConsistentRead: true })).Item?.data ?? null;
  const put = (pk, sk, data) => send(PutCommand, { Item: { pk, sk, data } });
  async function query(input) {
    const items = [];
    let ExclusiveStartKey;
    do {
      const r = await send(QueryCommand, { ConsistentRead: !input.IndexName, ...input, ExclusiveStartKey });
      items.push(...r.Items);
      ExclusiveStartKey = r.LastEvaluatedKey;
    } while (ExclusiveStartKey);
    return items;
  }
  // Two writers touching the same item at the same moment cancel one transaction with TransactionConflict,
  // which says nothing about the conditions: try again so "full" is only ever reported when it is true.
  async function transact(TransactItems) {
    for (let attempt = 0; ; attempt++) {
      try {
        return await doc.send(new TransactWriteCommand({ TransactItems }));
      } catch (e) {
        const conflictOnly = e.name === 'TransactionCanceledException' &&
          e.CancellationReasons?.some((r) => r.Code === 'TransactionConflict') &&
          !e.CancellationReasons.some((r) => r.Code === 'ConditionalCheckFailed');
        if (!conflictOnly || attempt >= 4) throw e;
        await new Promise((r) => setTimeout(r, 20 * (attempt + 1) + Math.random() * 30));
      }
    }
  }
  const partition = async (pk) =>
    (await query({ KeyConditionExpression: 'pk = :pk', ExpressionAttributeValues: { ':pk': pk } })).map((i) => i.data);

  return {
    getSettings: () => get('CONFIG', 'settings'),
    async putSettings(s) { await put('CONFIG', 'settings', s); },
    getCongregationContacts: () => get('CONFIG', 'congregationContacts'),
    async putCongregationContacts(c) { await put('CONFIG', 'congregationContacts', c); },

    listCongregations: () => partition('CONG'),
    async putCongregation(c) { await put('CONG', c.id, c); },
    async deleteCongregation(id) { await send(DeleteCommand, { Key: { pk: 'CONG', sk: id } }); },

    listLocations: () => partition('LOC'),
    getLocation: (id) => (id ? get('LOC', id) : null),
    async putLocation(loc) { await put('LOC', loc.id, loc); },
    async deleteLocation(id) { await send(DeleteCommand, { Key: { pk: 'LOC', sk: id } }); },

    listUsers: () => partition('USER'),
    getUser: (id) => (id ? get('USER', id) : null),
    async getUserByEmail(email) {
      if (!email) return null;
      const r = await send(GetCommand, { Key: { pk: 'EMAIL', sk: email }, ConsistentRead: true });
      return r.Item ? get('USER', r.Item.userId) : null;
    },
    // prevEmail is the address stored before this change, so the old claim on it can be released.
    async putUser(user, prevEmail = '') {
      const email = user.email || '';
      if (email === prevEmail) {
        await put('USER', user.id, user);
        return { ok: true };
      }
      const items = [{ Put: { TableName, Item: { pk: 'USER', sk: user.id, data: user } } }];
      if (email) {
        items.push({ Put: {
          TableName, Item: { pk: 'EMAIL', sk: email, userId: user.id },
          ConditionExpression: 'attribute_not_exists(pk) OR userId = :id', ExpressionAttributeValues: { ':id': user.id },
        } });
      }
      if (prevEmail) items.push({ Delete: { TableName, Key: { pk: 'EMAIL', sk: prevEmail } } });
      try {
        await transact(items);
        return { ok: true };
      } catch (e) {
        if (cancelled(e)) return { ok: false };
        throw e;
      }
    },
    async deleteUser(user) {
      const items = [{ Delete: { TableName, Key: { pk: 'USER', sk: user.id } } }];
      if (user.email) items.push({ Delete: { TableName, Key: { pk: 'EMAIL', sk: user.email } } });
      await transact(items);
    },

    async listBookings(from, to) {
      const items = await query({
        KeyConditionExpression: 'pk = :pk AND sk BETWEEN :from AND :to',
        ExpressionAttributeValues: { ':pk': 'BOOKING', ':from': from, ':to': `${to || '9999-12-31'}#￿` },
      });
      return items.map((i) => i.data);
    },
    async listUserBookings(userId) {
      const items = await query({
        IndexName: 'gsi1', KeyConditionExpression: 'gsi1pk = :pk', ExpressionAttributeValues: { ':pk': `UB#${userId}` },
      });
      return items.map((i) => i.data);
    },
    async getBooking(id) {
      const [date, locationId, slot, userId] = String(id).split('|');
      return userId ? get('BOOKING', bookingSk({ date, locationId, slot, userId })) : null;
    },
    // Returns 'ok', 'full' or 'duplicate'. The counter and the booking are written together or not at all.
    async addBooking(b, capacity) {
      try {
        await transact([
          { Update: {
            TableName, Key: { pk: 'SHIFT', sk: shiftSk(b) }, UpdateExpression: 'ADD n :one',
            ConditionExpression: 'attribute_not_exists(n) OR n < :cap', ExpressionAttributeValues: { ':one': 1, ':cap': capacity },
          } },
          { Put: {
            TableName, ConditionExpression: 'attribute_not_exists(pk)',
            Item: { pk: 'BOOKING', sk: bookingSk(b), gsi1pk: `UB#${b.userId}`, gsi1sk: `${b.date}#${b.slot}`, data: b },
          } },
        ]);
        return 'ok';
      } catch (e) {
        if (!cancelled(e)) throw e;
        return e.CancellationReasons[1]?.Code === 'ConditionalCheckFailed' ? 'duplicate' : 'full';
      }
    },
    async removeBooking(b) {
      try {
        await transact([
          { Delete: { TableName, Key: { pk: 'BOOKING', sk: bookingSk(b) }, ConditionExpression: 'attribute_exists(pk)' } },
          { Update: { TableName, Key: { pk: 'SHIFT', sk: shiftSk(b) }, UpdateExpression: 'ADD n :minus', ExpressionAttributeValues: { ':minus': -1 } } },
        ]);
        return true;
      } catch (e) {
        if (cancelled(e)) return false;
        throw e;
      }
    },
    // Changes fields of an existing booking; false when it is gone.
    async patchBooking(b, fields) {
      const keys = Object.keys(fields);
      const names = { '#d': 'data' };
      const values = {};
      keys.forEach((k, i) => {
        names[`#k${i}`] = k;
        values[`:v${i}`] = fields[k];
      });
      try {
        await send(UpdateCommand, {
          Key: { pk: 'BOOKING', sk: bookingSk(b) }, UpdateExpression: `SET ${keys.map((_, i) => `#d.#k${i} = :v${i}`).join(', ')}`,
          ConditionExpression: 'attribute_exists(pk)', ExpressionAttributeNames: names, ExpressionAttributeValues: values,
        });
        return true;
      } catch (e) {
        if (!cancelled(e)) throw e;
        return false;
      }
    },
    async markReminded(b) {
      try {
        await send(UpdateCommand, {
          Key: { pk: 'BOOKING', sk: bookingSk(b) }, UpdateExpression: 'SET #d.reminded = :t',
          ConditionExpression: 'attribute_exists(pk)', ExpressionAttributeNames: { '#d': 'data' }, ExpressionAttributeValues: { ':t': true },
        });
      } catch (e) {
        if (!cancelled(e)) throw e;
      }
    },

    async addNotification(n) {
      const sk = `${n.createdAt}#${Math.random().toString(36).slice(2, 10)}`;
      await send(PutCommand, { Item: {
        pk: `NOTIF#${n.userId}`, sk, data: { ...n, id: sk },
        expiresAt: Math.floor(Date.parse(n.createdAt) / 1000) + NOTIFICATION_DAYS * 86400,
      } });
    },
    async listNotifications(userId) {
      const r = await send(QueryCommand, {
        KeyConditionExpression: 'pk = :pk', ExpressionAttributeValues: { ':pk': `NOTIF#${userId}` },
        ScanIndexForward: false, Limit: 100,
      });
      return r.Items.map((i) => i.data);
    },
    async deleteNotifications(userId) {
      const pk = `NOTIF#${userId}`;
      const keys = await query({ KeyConditionExpression: 'pk = :pk', ExpressionAttributeValues: { ':pk': pk }, ProjectionExpression: 'sk' });
      for (let i = 0; i < keys.length; i += 25) {
        let pending = { [TableName]: keys.slice(i, i + 25).map((k) => ({ DeleteRequest: { Key: { pk, sk: k.sk } } })) };
        while (pending?.[TableName]?.length) {
          pending = (await doc.send(new BatchWriteCommand({ RequestItems: pending }))).UnprocessedItems;
        }
      }
    },

    async putPhoto(userId, photo) { await put('PHOTO', userId, photo); },
    async getPhoto(userId) { return get('PHOTO', userId); },
    async deletePhoto(userId) { await send(DeleteCommand, { Key: { pk: 'PHOTO', sk: userId } }); },

    async putDevice(d) { await put(`DEVICE#${d.userId}`, d.token, d); },
    async listDevices(userId) {
      const items = await query({ KeyConditionExpression: 'pk = :pk', ExpressionAttributeValues: { ':pk': `DEVICE#${userId}` } });
      return items.map((i) => i.data);
    },
    async deleteDevice(userId, token) { await send(DeleteCommand, { Key: { pk: `DEVICE#${userId}`, sk: token } }); },
  };
}
