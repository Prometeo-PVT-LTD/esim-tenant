/**
 * The version of the running image: the APP_VERSION build argument (the short commit hash
 * for dev builds, the version tag for releases), or "dev" when it is not set.
 */
export function appVersion(env: NodeJS.ProcessEnv = process.env): string {
  const value = env.APP_VERSION?.trim();
  return value ? value : "dev";
}
