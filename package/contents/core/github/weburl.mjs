const GITHUB_WEB_URL = /^https:\/\/github\.com\/[^\s'"<>\\]*$/;

export function isGithubWebUrl(url) {
  return typeof url === 'string' && GITHUB_WEB_URL.test(url);
}
