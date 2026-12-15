function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function invitationTemplate(
  workspaceName: string,
  inviterName: string,
  role: string,
  invitationUrl: string
) {
  return {
    subject: "You have been invited to a Taskline workspace",

    text: `
Hello,

${inviterName} invited you to join ${workspaceName} as ${role}.

Accept your invitation:
${invitationUrl}

This invitation expires in 7 days.

Taskline Team
    `.trim(),

    html: `
<h2>Workspace Invitation</h2>
<p>Hello,</p>
<p>
  <strong>${escapeHtml(inviterName)}</strong>
  invited you to join
  <strong>${escapeHtml(workspaceName)}</strong>
  as ${escapeHtml(role)}.
</p>
<p>
  <a href="${escapeHtml(invitationUrl)}">
    Accept invitation
  </a>
</p>
<p>This invitation expires in 7 days.</p>
<p>Taskline Team</p>
    `.trim(),
  };
}

export function passwordResetTemplate(
  name: string,
  resetUrl: string
) {
  return {
    subject: "Reset your Taskline password",

    text: `
Hello ${name},

We received a request to reset your password.

Reset your password:
${resetUrl}

This link expires in 1 hour.

If you did not request a password reset, ignore this email.

Taskline Team
    `.trim(),

    html: `
<h2>Password Reset</h2>
<p>Hello ${escapeHtml(name)},</p>
<p>We received a request to reset your password.</p>
<p>
  <a href="${escapeHtml(resetUrl)}">
    Reset password
  </a>
</p>
<p>This link expires in 1 hour.</p>
<p>If you did not request a password reset, ignore this email.</p>
<p>Taskline Team</p>
    `.trim(),
  };
}