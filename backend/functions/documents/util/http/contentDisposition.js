const QUOTED_STRING_UNSAFE = /[^\x20-\x7e]|["\\]/gu;
const RFC_5987_RESERVED = /['()*]/g;

const percentEncoded = (character) => `%${character.codePointAt(0).toString(16).toUpperCase()}`;

const asciiFallback = (fileName) => fileName.replace(QUOTED_STRING_UNSAFE, "_");

const utf8Encoded = (fileName) => encodeURIComponent(fileName).replace(RFC_5987_RESERVED, percentEncoded);

export const contentDispositionOf = (disposition, fileName) =>
  `${disposition}; filename="${asciiFallback(fileName)}"; filename*=UTF-8''${utf8Encoded(fileName)}`;
