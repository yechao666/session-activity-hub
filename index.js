/**
 * Host half of the session-activity-hub bundle.
 *
 * Every capability is a Client decoration over the Session list, the Session
 * status map, and the Workspace registry the page already holds, so the Host
 * half registers nothing. The bundle still owns a Loader row so its Client
 * module is composed into the page.
 */
export function apply() {}
