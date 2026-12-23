import nodemailer from 'nodemailer';
import type { Logger } from '../adapters/common.ts';

export type Mailer = {
  sendInviteEmail(input: {
    to: string;
    groupName: string;
    token: string;
    expiresAt: Date;
  }): Promise<void>;
  sendNotificationEmail(input: { to: string; title: string; body: string }): Promise<void>;
};

export function createMailer(
  options: { host?: string; port: number; from: string },
  logger: Logger,
): Mailer {
  const transporter = options.host
    ? nodemailer.createTransport({
        host: options.host,
        port: options.port,
        secure: false,
      })
    : undefined;

  async function send(to: string, subject: string, text: string) {
    if (!transporter) {
      logger.debug({ event: 'email_skipped_no_smtp' }, 'SMTP_HOST not set; skipping email send');
      return;
    }
    try {
      await transporter.sendMail({
        from: options.from,
        to,
        subject,
        text,
      });
    } catch {
      logger.warn({ event: 'email_send_failed' }, 'Failed to send email notification');
    }
  }

  return {
    async sendInviteEmail({ to, groupName, token, expiresAt }) {
      const subject = `You are invited to join ${groupName} on Kokom`;
      const text = [
        `You have been invited to join "${groupName}".`,
        `Invite token: ${token}`,
        `Expires at: ${expiresAt.toISOString()}`,
      ].join('\n');
      await send(to, subject, text);
    },

    async sendNotificationEmail({ to, title, body }) {
      await send(to, title, body);
    },
  };
}
