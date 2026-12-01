// A stand-in for the card-recognition entry in a build WITHOUT the feature. NOT USED TODAY: the feature has been public since 1.0.654 and the public copy ships the real entry.
// Kept in case it has to be held back again: while it was private, tools/publish-public.mjs copied THIS file over src/card-recognition-entry.ts in the public copy and left the
// real one and src/recognition/ out (docs/history/public-stubs-plan.md).
// It sits in src/ (not in tools/) so that `tsc` checks it at every build and its relative import is the same wherever it ends up.

import type { CardRecognitionEntry } from "./card-recognition-types";

export const createAddCardsScan: CardRecognitionEntry["createAddCardsScan"] = () => null;
export const cardRecognitionSettingRows: CardRecognitionEntry["cardRecognitionSettingRows"] = () => [];
export const startCardRecognition: CardRecognitionEntry["startCardRecognition"] = () => {};
export const stopCardRecognition: CardRecognitionEntry["stopCardRecognition"] = () => {};
export const FINGERPRINT_BASE_URL: CardRecognitionEntry["FINGERPRINT_BASE_URL"] = "";
