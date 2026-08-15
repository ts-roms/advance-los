/**
 * The worker validates the same environment schema as the API.
 *
 * Sharing it means a worker cannot start against a configuration the API would
 * have rejected — exactly the situation where a workflow quietly assesses
 * against the wrong database.
 */
export { validateEnvironment } from '@los/validation';
