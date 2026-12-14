export interface BankBrief {
  id: string;
  name: string;
}

export interface BatchBrief {
  id: string;
  bankId: string;
  fileName: string;
  status: string;
  progress: number;
  errorMessage: string | null;
  questionCount: number;
}
