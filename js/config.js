// Where the app gets its data. This file is replaced at deploy time.
//   mode 'demo': sample data kept in this browser, no sign-in (the public concept site).
//   mode 'api':  real sign-in with an e-mailed code, shared data behind `apiUrl`.
export const config = {
  mode: 'demo',
  apiUrl: '/api',
  auth: 'cognito', // 'dev' is accepted only by the local development server
  region: '',
  userPoolClientId: '',
};
