export type Persona = "student" | "faculty";

export type AppLanguage = "en" | "hi" | "mr" | "kn";

export type FaqCategory =
  | "Admissions"
  | "Fees"
  | "Departments"
  | "Academics"
  | "Facilities"
  | "Events";

export type DocumentType = "handbook" | "syllabus" | "events";

export const DOCUMENT_TYPE_OPTIONS: Array<{
  value: DocumentType;
  label: string;
}> = [
  { value: "handbook", label: "Handbook" },
  { value: "syllabus", label: "Syllabus" },
  { value: "events", label: "Events" },
];

export interface SourceCitation {
  id: string;
  source: string;
  page?: number;
  category: FaqCategory;
  documentType?: DocumentType | "faq";
  excerpt: string;
  isSample: boolean;
}

export interface ChatMessageItem {
  id: string;
  role: "user" | "assistant";
  text: string;
  timestamp: string;
  sources?: SourceCitation[];
  variant?: "normal" | "unknown" | "error";
  isSample?: boolean;
  isStreaming?: boolean;
  retryPrompt?: string;
}

export interface FaqItem {
  id: string;
  category: FaqCategory;
  question: string;
  answer: string;
  source: string;
  isSample: boolean;
}

export interface CampusDocument {
  id: string;
  name: string;
  category: FaqCategory;
  pages: number;
  sizeMb: string;
  uploadedAt: string;
  isSample: boolean;
}

export type UploadPreviewState = "idle" | "progress" | "success" | "rejected";
