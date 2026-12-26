// Every fixed word the admin shows, in one place.
(function () {
  'use strict';
  const W = (window.AdminWords = {});

  W.reasons = {
    danger: 'Someone may be in danger', under18: 'Seems under 18', sexual: 'Sexual talk or requests', hate: 'Hate or harassment',
    threats: 'Threats or violence', scam: 'Scam, spam or selling', private_info: 'Sharing private information', other: 'Something else', room: 'A whole room',
  };
  // The same words the person sees (rule_words in the database).
  W.rules = {
    unkind: 'Being unkind', hate: 'Hate or harassment', sexual: 'Sexual talk or requests', threats: 'Threats or violence', scam: 'Scams, spam or selling',
    private_info: 'Sharing private information', under18: 'Being under 18', danger: 'Putting someone in danger', host: 'Breaking the host agreement', other: 'Breaking the Circles rules',
  };
  W.ruleFor = { danger: 'danger', under18: 'under18', sexual: 'sexual', hate: 'hate', threats: 'threats', scam: 'scam', private_info: 'private_info' };
  W.removalReasons = { unkind: 'Being unkind', sexual: 'Sexual talk', spam: 'Spam or selling', off_topic: 'Off topic', other: 'Something else' };
  W.doors = { talk: 'Talk', play: 'Play', learn: 'Learn', support: 'Support' };
  W.can = {
    safety: ['Safety', 'Reports, danger alerts, people and appeals. Can warn and pause.'],
    close: ['Close accounts', 'Can close an account for good, and open it again.'],
    hosts: ['Hosts', 'Host applications and hosts.'],
    messages: ['Messages', 'Answers to Help & contact.'],
    rooms: ['Rooms', 'Live rooms and groups. Can end a room.'],
    settings: ['Settings', 'The nightly hour.'],
  };
  W.kinds = {
    dismiss: 'Nothing wrong', warn: 'Warned', pause_24: 'Paused for 24 hours', pause_168: 'Paused for 7 days', pause_720: 'Paused for 30 days', close: 'Closed the account',
    stop_hosting: 'Stopped them hosting', note: 'Left a note', reopen: 'Opened it again', undo: 'Undid an action', read_messages: 'Read the private messages in a report',
    birth_date: 'Changed a birth date', host_approve: 'Approved a host', host_changes: 'Asked for changes to a host application', host_reject: 'Said no to a host application',
    one_on_one_off: 'Turned their one-on-one off', one_on_one_on: 'Turned their one-on-one on', appeal_yes: 'Agreed with an appeal', appeal_no: 'Kept a decision after an appeal',
    message_reply: 'Replied to a message', message_done: 'Marked a message done', room_look: 'Looked at who was in a private room', room_end: 'Ended a room',
    room_remove: 'Removed someone from a room', take_down: 'Took a group or time down', nightly: 'Changed the nightly hour', phone_on: 'Added a danger alert phone',
    phone_off: 'Removed a danger alert phone', team_add: 'Added an admin', team_change: 'Changed what an admin can do', team_remove: 'Took someone off the team',
    team_code: 'Made a sign-in code', team_reset: 'Reset a second step',
  };
  W.undoable = (kind) => ['dismiss', 'warn', 'close', 'stop_hosting'].includes(kind) || String(kind).startsWith('pause_');
  W.errors = {
    offline: "That didn't go through. Check your internet and try again.",
    failed: 'Something went wrong on the server. Try again in a moment.',
    not_admin: "This account isn't on the Circles team.",
    need_code: 'Enter your 6-digit code again to carry on.',
    not_allowed: "You don't have permission for that. The owner can change this on the Team page.",
    not_found: "That isn't there any more.",
    about_you: "This is about you or was sent by you, so another admin has to handle it.",
    already_done: 'Someone has already dealt with this one.',
    taken: 'Another admin is working on this one.',
    need_note: 'Write a short note first.',
    need_rule: 'Choose the rule that was broken.',
    person_gone: "There's no account to act on. They deleted it, or the report doesn't say who it is.",
    on_the_team: 'They are on the Circles team. Only the owner can act on them.',
    closed_already: 'Their account is already closed.',
    not_host: "They aren't a host.",
    at_risk: 'This is the person who may need help, so they can’t be punished from here.',
    undone_already: 'This was already undone.',
    cannot_undo: "This one can't be undone.",
    check_licence: 'Look up their licence first, tick the box and say where you checked.',
    paused: 'Their account is paused, so they can’t become a host now.',
    changed_since: 'Their account has changed since this appeal. Open their page to see it.',
    room_is_private: 'Nobody can see who is in this room, unless there is an open report from it.',
    is_owner: "The owner can't be changed here.",
    is_member: 'That email belongs to a Circles account. Use another one, only for the admin.',
    bad_name: 'Write their name.',
    bad_email: "That email address doesn't look right.",
    bad_date: "That date doesn't look right.",
    bad_zone: "That time zone isn't one we know. Try Africa/Lagos.",
    no_such_nickname: 'Nobody has that nickname.',
    voice_down: "The voice server can't be reached right now, so the live rooms can't be shown.",
    wrong_login: "That email and password don't match.",
    wrong_code: "That code isn't right, or it has run out.",
    weak_password: 'Choose a longer password: at least 12 letters or numbers.',
    too_many: 'Too many tries. Wait a few minutes.',
  };
  W.say = (e) => W.errors[e && e.code] || W.errors.failed;
})();
