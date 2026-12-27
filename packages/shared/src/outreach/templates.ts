// Message templates for reaching out about a job. Plain text with fill-ins:
// {firstName}, {company}, {jobTitle}, {myName}. The user edits before sending;
// Dogear never sends anything. Only the connection note has a limit.

export const MESSAGE_SITUATIONS = ["connection_note", "after_accept", "recruiter", "team_member", "hiring_manager", "thank_you"] as const;
export type MessageSituation = (typeof MESSAGE_SITUATIONS)[number];

// LinkedIn's connection note length.
export const CONNECTION_NOTE_MAX = 200;

// Where one real detail about the person's work goes. It stays visible in
// brackets until filled, so it is never sent by accident.
export const DETAIL_SLOT = "[one specific detail about their work]";

// Short, one ask each, a detail slot in all but the connection note.
export const MESSAGE_TEMPLATES: Record<MessageSituation, string> = {
  connection_note:
    "Hi {firstName}, I applied for the {jobTitle} role at {company} and would love to connect and learn about the team. {myName}",

  after_accept: `Hi {firstName},

Thanks for connecting. I applied for the {jobTitle} role at {company}, and I noticed ${DETAIL_SLOT}.

Would you have 15 minutes in the next couple of weeks to tell me what the work is like day to day?

Thank you,
{myName}`,

  recruiter: `Hi {firstName},

I applied for the {jobTitle} role at {company}, and ${DETAIL_SLOT} is a big part of why it stood out to me.

Is there anything I can share that would help as you review applications?

Thank you,
{myName}`,

  team_member: `Hi {firstName},

I applied for the {jobTitle} role at {company} and came across your work on ${DETAIL_SLOT}.

Would you be open to a 15-minute call about what the team is like? I'll work around your schedule.

Best,
{myName}`,

  hiring_manager: `Hi {firstName},

I applied for the {jobTitle} role at {company}. What I read about ${DETAIL_SLOT} is the kind of work I want to do next.

Would you be open to a short conversation about what you're looking for in this role?

Best regards,
{myName}`,

  thank_you: `Hi {firstName},

Thank you for talking with me about the {jobTitle} role at {company}. I keep thinking about what you said about ${DETAIL_SLOT}.

If there's anything else I can share, I'd be glad to send it.

Warm regards,
{myName}`,
};

export type TemplateValues = {
  name?: string | null;
  company?: string | null;
  jobTitle?: string | null;
  myName?: string | null;
  // One real detail about their work; empty leaves the bracket visible.
  detail?: string | null;
};

// Missing values become plain placeholders the user fills in.
const or = (value: string | null | undefined, placeholder: string) => value?.replace(/\s+/g, " ").trim() || placeholder;

export function fillTemplate(situation: MessageSituation, values: TemplateValues): string {
  const firstName = or(values.name, "").split(" ")[0] || "[Name]";
  const fills: Record<string, string> = {
    firstName,
    company: or(values.company, "[Company]"),
    jobTitle: or(values.jobTitle, "[Job title]"),
    myName: or(values.myName, "[Your name]"),
  };
  const text = MESSAGE_TEMPLATES[situation].replace(/\{(firstName|company|jobTitle|myName)\}/g, (_m, key: string) => fills[key]!);
  const detail = values.detail?.replace(/\s+/g, " ").trim();
  return detail ? text.replace(DETAIL_SLOT, detail) : text;
}

// Change the detail inside text the user may have edited by hand, touching
// nothing else: the bracket (or the previous detail, when it appears exactly
// once) becomes the new detail; an empty new detail brings the bracket back.
// null when it cannot tell where the detail is: then leave the text alone.
export function applyDetail(text: string, previousDetail: string, nextDetail: string): string | null {
  const previous = previousDetail.replace(/\s+/g, " ").trim();
  const next = nextDetail.replace(/\s+/g, " ").trim() || DETAIL_SLOT;
  const target = previous || DETAIL_SLOT;
  if (text.split(target).length - 1 !== 1) return null;
  return text.replace(target, next);
}
