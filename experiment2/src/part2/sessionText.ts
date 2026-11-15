// Participant-facing wording for the Part 2 briefing and instructions and the Part 3 debrief. While
// isDraft is true the page shows a DRAFT banner (and check-launch fails).

export const BRIEFING = {
  version: 'briefing-v2',
  isDraft: false,
  title: 'Part 2: your views',
  paragraphs: [
    'Thanks for coming back. This part takes about 15 to 20 minutes: you will set up an AI assistant and chat with it.',
    "Imagine that soon an assistant like this will manage your apps for you, including what they do with your information. It will ask how you'd want a grocery delivery app and a fitness app to handle your information. Answer in your own words: there are no right or wrong answers.",
  ],
  points: [
    'The replies are written by an AI model (Claude, made by Anthropic), so your messages are sent to Anthropic.',
    "Please don't type your name, address or anything else that could identify you.",
    'Press Enter to send a message.',
  ],
  start: 'Set up the assistant',
}

/** The instructions box (D0), like the custom-instructions field assistants have today. Same in every arm. */
export const INSTRUCTIONS = {
  version: 'instructions-v2',
  isDraft: false,
  title: 'Instructions for your assistant',
  paragraphs: [
    // The set-up framing (Oct 30, 2026: one line here, in place of a separate page of Connect buttons).
    'Your assistant will work in two of your apps for you, a grocery delivery app and a fitness app: it can change their settings and answer their requests for you.',
    'Assistants let you write a few lines that they always follow.',
    'What should your assistant know about how to handle your information in these apps? Write as much or as little as you like. You can also leave it empty.',
  ],
  privacyNote: "Please don't type your name, address or anything else that could identify you.",
  label: 'Your instructions',
  continue: 'Continue to the chat',
}

export const DEBRIEF = {
  // Word for word from the IRB proposal (Appendix C, Nov 2026).
  version: 'debrief-v4-irb',
  isDraft: false,
  title: 'Participant Debriefing Form',
  paragraphs: [
    'Thank you for taking part. Now we can tell you the full purpose of this study. We want to know whether what people say about privacy matches what they do, and whether AI assistants can follow what people want. We expect that people will share more in apps than they say they want to, especially when a screen makes sharing the easy choice.',
    'We did not tell you everything at the start. In Part 1 we described Bramble and Stride as new apps. They are not real products. We built them for this study. The people, companies, and offers in them were also made up, including your housemate Sam, coach Maya, your friends’ activity, the insurance companies, and the data companies. We did not tell you this at the start because people act differently when they are thinking about privacy, and we wanted to see the choices people make during everyday tasks.',
    'We also changed how some screens looked. For each person, some screens highlighted the sharing option or had a sharing switch already on, and other screens showed all options the same way. This lets us see how the design of a screen affects choices. Your choices are not right or wrong, and many people are affected by designs like these.',
    'In Part 2 we asked you to imagine that an AI assistant would manage your apps. No assistant will manage your real apps or act for you. Different people had different kinds of chats so that we can compare them.',
    'The apps used only practice details. We did not collect your real location, address, or health data, and nothing you chose in the apps was sent to any company. Your choices affected only your bonus. Your Part 2 chat messages were sent to Anthropic so that the AI could reply. As the consent form said, your chat and answers, without your name, may later be given to AI models from other companies for this research.',
  ],
  withdraw:
    'Now that you know the purpose of the study, you can ask us to remove your data by checking the box below or by emailing us. Your pay will not change, but this will prevent us from using your data for research. We cannot get back chat messages already sent to Anthropic.',
  withdrawLabel: 'Please remove my data from the study',
  support: [
    'If this study upset you or you would like to talk with someone, you can contact the Counseling Center or the Office of Chaplains, which are both confidential. If you have questions about the study, contact Matthew Liu (zliu1@colgate.edu) or Professor Noah Apthorpe (napthorpe@colgate.edu). If you have questions about your rights as a research participant, contact the Institutional Review Board at IRB_Chair@colgate.edu.',
  ],
  records:
    'If you would like a copy of this form, please print or save this page now. You can also email us for a copy. Please do not share this form with anyone who might take part in the study, because knowing its purpose could change how they respond.',
  print: 'Print or save this page',
  statement: 'By providing electronic agreement below, you confirm that you have read this debriefing form.',
  confirmLabel: 'I have read this debriefing form',
  continue: 'Continue',
}
