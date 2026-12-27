// Consent to the privacy notice (links/privacy.html).
//
// The version people agree to. Raise it, here and at the top of the notice, only when the notice changes in
// an important way (new information collected, someone new who can see it, another use): everyone is then
// asked again. A small correction changes only the notice's date.
// Version 1 was the notice up to 1.8.0; consent ticked at the old sign-up (privacyConsentAt) was for that one.
export const NOTICE_VERSION = 2;

// `version` is the one the server asks for (sync's noticeVersion).
export const hasAgreed = (u, version = NOTICE_VERSION) => !!u?.consentAt && Number(u.consentVersion) >= version;
