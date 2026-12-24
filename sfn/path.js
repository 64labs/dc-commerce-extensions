// Mirrors the Storefront Next reader, which ignores any path that does not match.
const PATH_PATTERN = /^\/(?:[A-Za-z0-9\-._~/]|%[0-9A-Fa-f]{2})*\*?$/
const MAX_PATH_LENGTH = 256

/**
 * @param {string} path
 * @returns {string|undefined} editor-facing error, or undefined when the path is valid
 */
export const getPathError = (path) => {
  if (!path) {
    return 'Enter a URL path.'
  }
  if (!path.startsWith('/')) {
    return 'Enter a path that starts with /, without the domain (eg. /best-sellers).'
  }
  if (path.length > MAX_PATH_LENGTH) {
    return `Enter a path of ${MAX_PATH_LENGTH} characters or fewer.`
  }
  if (/[?#]/.test(path)) {
    return 'Remove the query string or # fragment from the path.'
  }
  if (path.slice(0, -1).includes('*')) {
    return 'Use * only once, at the end of the path (eg. /test/*).'
  }
  if (/%(?![0-9A-Fa-f]{2})/.test(path)) {
    return 'After each %, enter two characters from 0-9 and A-F (eg. %20 for a space). Write a % sign itself as %25.'
  }
  if (!PATH_PATTERN.test(path)) {
    return 'Use only letters A-Z, digits and - . _ ~ / in the path. Percent-encode the rest (eg. %20 for a space).'
  }
}
