// Message templates for reaching out about a job. Plain text with fill-ins:
// {firstName}, {company}, {jobTitle}, {myName}. The user edits before sending;
// Dogear never sends anything. Only the connection note has a limit.

export const MESSAGE_SITUATIONS = ["connection_note", "after_accept", "recruiter", "team_member", "hiring_manager", "thank_you"] as const;
export type MessageSituation = (typeof MESSAGE_SITUATIONS)[number];

// LinkedIn's connection note length.
export const CONNECTION_NOTE_MAX = 200;

export const MESSAGE_TEMPLATES: Record<MessageSituation, string> = {
  connection_note:
    "Hi {firstName}, I applied for the {jobTitle} role at {company} and would love to connect and learn about the team. {myName}",

  after_accept: `Hi {firstName},

Thanks for connecting. I recently applied for the {jobTitle} role at {company}, and I'd love to hear what the work looks like day to day.

If you have 15 minutes in the next week or two, I'd be grateful for a quick chat. And if someone else on the team would be better to talk to, a pointer would mean a lot.

Thank you,
{myName}`,

  recruiter: `Hi {firstName},

I applied for the {jobTitle} role at {company} and wanted to say hello directly. The role lines up closely with the work I want to keep doing, and I'm happy to share anything that would help as you review applications.

Is there anything you'd like to know from me?

Thank you for your time,
{myName}`,

  team_member: `Hi {firstName},

I came across your profile while reading about the {jobTitle} role at {company}, which I recently applied for. I'd love to hear what you enjoy about working on the team and what a typical week looks like.

If you're open to a short call, I'll work around your schedule. Either way, thanks for reading.

Best,
{myName}`,

  hiring_manager: `Hi {firstName},

I recently applied for the {jobTitle} role at {company}. From what I've read, your team is working on things I'd be excited to contribute to, so I wanted to introduce myself directly.

I'd welcome the chance to talk about what you're looking for in this role and how I could help. Thank you for considering my application.

Best regards,
{myName}`,

  thank_you: `Hi {firstName},

Thank you for taking the time to talk with me about the {jobTitle} role at {company}. I enjoyed learning more about the team, and our conversation made me even more excited about the work.

Please let me know if there's anything else I can share.

Warm regards,
{myName}`,
};

export type TemplateValues = { name?: string | null; company?: string | null; jobTitle?: string | null; myName?: string | null };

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
  return MESSAGE_TEMPLATES[situation].replace(/\{(firstName|company|jobTitle|myName)\}/g, (_m, key: string) => fills[key]!);
}
