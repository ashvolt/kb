/**
 * The guided interview in the studio. Like change requests, the studio does not implement it: whoever
 * starts the studio (the kbx CLI) passes an implementation. Without one, the Interview view is hidden.
 */

export interface InterviewQuestion {
  /** Stable key, e.g. "roles", "ac:FEAT-cancel-an-order". */
  key: string;
  section: "product" | "people" | "capabilities" | "features" | "quality" | "context";
  text: string;
  help: string;
  /** One item per line. */
  list: boolean;
  /** An empty answer means "none". Otherwise the question needs an answer (or is skipped). */
  optional?: boolean;
  /** Names to pick from (roles for "who can…"). */
  choices?: string[];
}

export interface InterviewState {
  questions: InterviewQuestion[];
  /** Questions answered so far (in the transcript). */
  answered: number;
}

export interface InterviewResult {
  /** Node ids created by this answer. */
  created: string[];
  updated: string[];
}

export interface StudioInterview {
  state(): Promise<InterviewState>;
  /** Only open questions can be answered; `text` lines are list items. */
  answer(key: string, text: string): Promise<InterviewResult>;
}
