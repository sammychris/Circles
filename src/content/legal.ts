// The Privacy Policy and Terms, in plain words. Drafts written for the open test: Sammy should check
// them, and a lawyer should look them over before a wide launch (see docs/BUILD_NOTES.md).
// Everything here must stay true to what the app actually does.

// Sammy's contact address for privacy questions. Until he gives one, the text points to a way that
// works today: a report reaches the Circles team.
export const CONTACT_EMAIL: string | null = null;

export const LEGAL_UPDATED = '25 December 2026';

export type LegalSection = { heading: string; paragraphs: string[] };
export type LegalDoc = { title: string; intro: string; sections: LegalSection[] };

const contactLine = CONTACT_EMAIL
  ? `Write to us at ${CONTACT_EMAIL} with any question about your data.`
  : 'To ask what we hold about you, or to correct it, tap Report in any room, choose "The whole room" and write your question. It comes straight to the Circles team. You can delete your account yourself any time in Me.';

export const PRIVACY: LegalDoc = {
  title: 'Privacy Policy',
  intro:
    "Circles is a place to talk with a few real people by voice. This page says what we keep about you, who can see it, and how to delete it. We've kept it short and plain.",
  sections: [
    {
      heading: 'What other people see',
      paragraphs: [
        'Only the nickname you choose, and a round picture with its first letter. Never your real name, phone number, email or birthday.',
        'Nobody is ever shown that you are in a "Need someone to talk to" room. Not friends, not anyone.',
        "Saves are secret. You only connect with someone when you both save each other, and only you two can see it. Nobody sees who saved whom.",
      ],
    },
    {
      heading: 'What we keep',
      paragraphs: [
        'A random account number that ties your account together. It is not your phone number.',
        'Your nickname, and your date of birth. We use your date of birth only to check you are 18 or over. We never show it to anyone.',
        'Your email, only if you choose to add one.',
        'Things you do to keep rooms safe: reports you send, people you block. Reports are only seen by the Circles team. A report also carries a short description of what was on the table at the time, and the nicknames of the people who were in the room. A report from a "Need someone to talk to" room never lists who was there.',
        'If you press danger, an alert goes straight to the Circles team: your nickname, the room, who it is about, and whether you blocked them. Pressed from a private chat, your last messages with that person go too. Only the Circles team sees it.',
        'If a trained host removes you from a room, a note of it with the reason, and your appeal if you send one, so the Circles team can check it was fair.',
        'If the Circles team warns you, pauses your account or closes it: what they did and why, your appeal, and their answer. Messages you send us from Help & contact, and our reply.',
        'Photos you put on the table. They are shared only with the people in that room, through links that stop working after 3 hours, and the photos are deleted about 3 hours later. If someone reports them, they are kept so the Circles team can check them.',
        'Private messages between you and one other person, for 30 days. Then they are deleted. Neither of you is told whether the other has read them.',
        'Who can read a private message: the two of you. If one of you reports the other, up to 20 of your messages are copied to the report, and the Circles team reads them. Messages are not locked end to end, so the people who run Circles could open them. We only look at the ones someone reports.',
        'A private message you take back is gone from both phones straight away. We hold it for the rest of the 30 days only so that it can still be reported.',
        "Saves, and thank-yous you give with the room they were for. A thank-you is never shown with your name, and we don't keep scores, streaks or rankings.",
        'Which rooms exist, their titles, and who opened each one, so we can put people into rooms.',
        'Technical records our providers keep to run the service, such as your internet address, times you connected, and the nickname and room you used for voice.',
        'If you share a room link, it carries your nickname, so your friend sees who invited them.',
        'Rooms you schedule and weekly groups you start or join, and reminders you set. Others only ever see how many are going, never who. In the nightly hour, which of its rooms you went into is kept for about 3 hours, so you can get back to the same people.',
        'Invitations between you and people you saved who saved you too. Only the person invited sees who sent it.',
        "Times you book with a host, or offer as a host. Only you two can see who booked. If you ask to be told when people are here, that you asked.",
        'If you allow notifications, an address for your phone so we can send you alerts, such as an invitation. It is removed when you log out.',
      ],
    },
    {
      heading: 'What we never keep',
      paragraphs: [
        'Your voice. Rooms are live and are not recorded by us.',
        'Your shared screen. It goes live to the people in the room who choose to see it, and is never recorded.',
        'Notes on the table, and what is playing in Watch together. They live on the phones in the room and are gone when the room ends.',
        'The chat everyone in a room shares. Its messages are only passed between the people in the room while it is happening, and are gone when you leave.',
        'Games. Game moves are never stored. Find the Impostor words and votes are deleted when the game ends, or within a few hours if a game is left unfinished.',
      ],
    },
    {
      heading: 'Who helps us run Circles',
      paragraphs: [
        'Supabase keeps our accounts, database and table photos. LiveKit carries the live voice, room chat and shared screens between the people in a room. Expo builds and delivers the app, and passes on alerts to your phone through Google Firebase. Brevo sends the sign-in codes to your email, if you add one. They handle data only to run Circles for us.',
        'Watch together uses the official YouTube and Vimeo players. When you tap to watch, YouTube or Vimeo can see that you are watching, under their own privacy policies.',
        'Your data may be stored on, or pass through, servers outside Nigeria.',
        'We do not sell your data, and there are no adverts in rooms.',
      ],
    },
    {
      heading: 'How long we keep it',
      paragraphs: [
        'Your account stays until you delete it. Deleting your account (Me, then Delete my account) deletes your nickname, date of birth, email, saves, blocks, thank-yous, reminders, group places, invitations, private messages (on both sides) and phone alert addresses straight away.',
        'Reports, and the messages copied to them, are kept while they help us keep people safe, then deleted. A report you sent stays after you delete your account, without your account linked, so we can still act on it. A report about you keeps the nickname you had.',
        'If we paused or closed your account, we keep its nickname and a code for the phone you used, even after you delete it, so a pause can\'t be skipped by starting again. For a pause, only until it ends.',
      ],
    },
    {
      heading: 'Your rights',
      paragraphs: [
        'You can ask what we hold about you, ask us to correct it, or delete it. Nigerian data protection law gives you these rights.',
        contactLine,
      ],
    },
    {
      heading: 'Age',
      paragraphs: ['Circles is for people 18 and over. If we learn someone is under 18, we close their account.'],
    },
    {
      heading: 'Changes',
      paragraphs: ['If we change this page in a way that matters, we will tell you in the app first.'],
    },
  ],
};

export const TERMS: LegalDoc = {
  title: 'Terms',
  intro:
    'These are the rules for using Circles. By using Circles you agree to them. Circles is a test version right now, so things will change and sometimes break.',
  sections: [
    {
      heading: 'Who can use Circles',
      paragraphs: ['You must be 18 or over. Use the date of birth that is really yours.'],
    },
    {
      heading: 'Be kind',
      paragraphs: [
        'Everyone in a room is a real person. Listen, take turns, and leave room for others.',
        'Use your nickname only. Never share anyone’s real name, phone number, address or location, including your own if you are not sure.',
        'No sexual talk or requests, no hate or harassment, no threats or violence, no scams, spam or selling, and nothing illegal.',
      ],
    },
    {
      heading: 'Keeping rooms safe',
      paragraphs: [
        'Tap anyone to block or report them. They are never told who did it.',
        'We may remove someone from a room, pause their account, or close it if they break these rules. Serious cases may be passed to the police.',
      ],
    },
    {
      heading: 'Support rooms are not a crisis or medical service',
      paragraphs: [
        '"Need someone to talk to" rooms are kind people listening, with a trained host. They are not therapy, medical care or an emergency service.',
        'If you or someone else is in danger right now, contact your local emergency services or go to the nearest hospital.',
      ],
    },
    {
      heading: 'What you say',
      paragraphs: [
        'You are responsible for what you say in rooms, chat and private messages. Rooms are not recorded, so please report anything wrong when it happens.',
      ],
    },
    {
      heading: 'The test version',
      paragraphs: [
        'Circles is free during the test. Features may change, stop or be removed. We may ask for an email or phone number to keep using Circles later, and we will tell you before we do.',
        'We do our best to keep Circles running and safe, but we cannot promise it will always work. As far as the law allows, we are not responsible for losses from using it.',
      ],
    },
    {
      heading: 'The law',
      paragraphs: ['These terms are governed by the laws of Nigeria.'],
    },
  ],
};
