// The consent form, word for word from the IRB proposal (Appendix A, Nov 2026). Change `version`
// whenever the wording changes; the version is saved on each participant's record.
export const CONSENT = {
  version: 'v3-irb',
  isDraft: false,
  title: 'Certificate of Informed Consent',
  sections: [
    {
      heading: 'Overview and Procedure',
      paragraphs: [
        'You are being asked to take part in a research study about the choices people make when they use smartphone apps and AI assistants. Please read this form and ask any questions before you decide. The study has three parts. Part 2 is one week after Part 1, and Part 3 is two to three days after Part 2. You must have your own smartphone and a computer.',
        'In Part 1 (about 30 minutes, on your phone), you will do short tasks in practice versions of two apps: a grocery delivery app and a fitness app. You will then answer questions about the apps and look up a few settings on your phone. In Part 2 (about 15 to 20 minutes, on a computer), you will have a typed chat with an AI assistant about how apps should handle your information. In Part 3 (about 15 to 20 minutes, on your phone or a computer), you will answer questions. We will not record audio or video.',
      ],
    },
    {
      heading: 'Risks and Benefits',
      paragraphs: [
        'The risks are minimal and similar to using a normal phone app, interacting with an online AI chatbot, or completing an online survey. You may not benefit directly from this study, but you will contribute to computer science research about user preferences.',
      ],
    },
    {
      heading: 'Confidentiality',
      paragraphs: [
        "We will keep your information private, within the limits of the law. We will use a code for you in place of your name. Only the research team can link that code to your name and email, and we will delete that list after data collection and payments are done. Your answers are stored on Colgate's Google Drive, where only the research team can open them. Your signed consent is kept apart from your answers and does not include your code. To pay you, we give your name and payment amount to the Colgate office that manages Gate card payments, but not your answers.",
        'In Part 1, you will enter a name or nickname and a ZIP code, which stay on your phone and are not sent to us. The apps you use for this part will save the choices you make as you interact with the apps, the time it takes you to complete the tasks, and basic device details, such as your screen size.',
        'In Part 2, your chat messages are sent to Anthropic, the company that makes the AI agent you will interact with. Please do not type your name, address, or anything else that could identify you into the chat. Later, your chat and answers, without any identifying information, may be given to other AI models from other companies as part of this research. If we publish results or quote your words, we will not include your name or any other identifying information.',
      ],
    },
    {
      heading: 'Compensation',
      paragraphs: [
        'You will be paid on your Colgate Gate card: $5 for each part, plus a bonus for Part 1 based on the points and coins you keep in the apps (between $0 and $3). We will add each payment to your Gate card within one week after you finish that part. If you stop early, you will still get the $5 for the part you started. The points bonus is paid only if you finish Part 1.',
      ],
    },
    {
      heading: 'Your Rights',
      paragraphs: [
        'Taking part is your choice. You can say no. You can stop at any time by closing the page, and you can skip any demographic question, such as your age range or gender, that you do not want to answer. You will not lose your base pay, and your choice will not affect your standing at Colgate. You can ask us to remove your data by emailing us within one week of completing the study. We cannot delete chat messages already sent to Anthropic.',
      ],
    },
    {
      heading: 'Contact Information',
      paragraphs: [
        'If you have questions about the study, contact Matthew Liu (zliu1@colgate.edu) or the principal investigator, Professor Noah Apthorpe (napthorpe@colgate.edu). All research using human volunteers is reviewed by the Colgate University Institutional Review Board (IRB). If you have questions or concerns about your rights, email the IRB at IRB_Chair@colgate.edu.',
      ],
    },
    {
      heading: 'For Your Records',
      paragraphs: ['If you would like a copy of this form, please print or save this page now. You can also email us for a copy.'],
    },
  ],
  statement:
    'By typing your name and choosing “I agree” below, you confirm that 1) you have read this consent form, 2) you agree to take part in this study, and 3) you are 18 years old or older.',
  nameLabel: 'Your full name (electronic signature)',
  print: 'Print or save this page',
  agree: 'I agree',
  decline: 'I do not agree',
}

/** Longest typed name kept (the rules allow the same). */
export const MAX_SIGNATURE_CHARS = 100
