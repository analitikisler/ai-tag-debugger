// A request the browser cancelled (a goodbye hit as the page is left, a page that navigated away) is "aborted": it may
// well have been sent, and it says nothing about the site's setup, so it is no failure. Neither is an answer the
// browser kept from the page (opaque response or cross-origin rules): the platform had the request by then.
export const NOT_FAILED = /^net::ERR_(ABORTED|BLOCKED_BY_ORB|BLOCKED_BY_RESPONSE.*)$/;
