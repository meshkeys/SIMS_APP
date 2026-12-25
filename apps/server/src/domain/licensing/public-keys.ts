/**
 * The public keys this build accepts licences from (keyId → PEM), ADR-068.
 *
 * Written by `npm run licence:keygen`, which keeps the matching private key
 * outside the repository. Only public keys belong here: they can check a
 * licence but cannot make one. Keep an old key listed while licences signed
 * with it are still in use.
 */
export const LICENCE_PUBLIC_KEYS: Readonly<Record<string, string>> = {
  // licence-keys:start
  '58ec70353f44': "-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEA2nZFOl/33aUaQ6eni571v7k9yfxrIJeDWcDcd283JJE=\n-----END PUBLIC KEY-----\n",
  // licence-keys:end
};
