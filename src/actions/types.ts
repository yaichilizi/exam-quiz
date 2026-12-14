export type FormState = { error?: string; message?: string } | null;

export type ActionResult = { ok: true } | { ok: false; error: string };

export type CreateBankResult = { ok: true; id: string } | { ok: false; error: string };

export type CreateSessionResult = { ok: true; sessionId: string } | { ok: false; error: string };

export type SaveAnswerResult =
  | {
      ok: true;
      reveal?: {
        isCorrect: boolean;
        correctAnswer: string[];
        explanation: string | null;
      };
      savedAt: string;
    }
  | { ok: false; error: string };
