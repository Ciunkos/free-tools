/* Schemas for messages from the other browser (send-files): only the zod/mini pieces used, so the bundle stays small. */
export { object, strictObject, string, number, int, boolean, array, literal, union, discriminatedUnion, optional, nullable, record, tuple, enum as oneOf, minLength, maxLength, gte, lte, minimum, maximum, regex, length } from 'zod/mini';
