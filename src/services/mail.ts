import nodemailer from "nodemailer";
import { env } from "../config/env";

export type EmailMessage = {
  to: string;
  subject: string;
  text: string;
  html: string;
};

type MailSender = (message: EmailMessage) => Promise<void>;

let testSender: MailSender | undefined;

export function setTestMailSender(sender?: MailSender): void {
  if (env.NODE_ENV !== "test") {
    throw new Error("Test mail sender is only allowed in tests");
  }

  testSender = sender;
}

const transporter = nodemailer.createTransport({
  host: env.SMTP_HOST,
  port: env.SMTP_PORT,
  secure: false,
  connectionTimeout: 5000,
  greetingTimeout: 5000,
  socketTimeout: 10000,
});

export async function sendMail(
  message: EmailMessage
): Promise<void> {
  if (env.NODE_ENV === "test" && testSender) {
    await testSender(message);
    return;
  }

  if (env.NODE_ENV === "production") {
    if (!env.RESEND_API_KEY || !env.EMAIL_FROM) {
      throw new Error("Production email service is not configured");
    }

    const response = await fetch(
      "https://api.resend.com/emails",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.RESEND_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: env.EMAIL_FROM,
          to: [message.to],
          subject: message.subject,
          text: message.text,
          html: message.html,
        }),
        signal: AbortSignal.timeout(10000),
      }
    );

    if (!response.ok) {
      throw new Error(
        `Email delivery failed with status ${response.status}`
      );
    }

    return;
  }

  await transporter.sendMail({
    from: env.EMAIL_FROM ?? "Taskline <no-reply@taskline.test>",
    to: message.to,
    subject: message.subject,
    text: message.text,
    html: message.html,
  });
}