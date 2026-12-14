// Provider-agnostic email sender interface for plain-text applications with static CV attachment.
export interface SendApplicationRequest {
  toEmail: string;
  toName?: string | null;
  subject: string;
  plainTextBody: string;
  cvAbsolutePath: string;
  cvAttachmentFilename: string;
  dryRun: boolean;
}

export interface SendApplicationResult {
  messageId: string;
  simulatedDryRun: boolean;
}

export interface EmailSender {
  verifyConnection(): Promise<boolean>;
  sendApplicationEmail(request: SendApplicationRequest): Promise<SendApplicationResult>;
}
