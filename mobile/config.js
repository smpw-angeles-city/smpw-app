// The phone app's copy of js/config.js: always the live sign-in and API. These values are public
// (the same ones the live site serves); they come from the Terraform outputs of the SMPW stack.
export const config = {
  mode: 'api',
  apiUrl: 'https://api.smpw.zealient.dev',
  auth: 'cognito',
  region: 'ap-southeast-1',
  userPoolClientId: '6lsj5fvapc0pop0gp2gr259cr1',
};
