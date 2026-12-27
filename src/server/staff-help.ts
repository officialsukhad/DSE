import "server-only";
import { readEnv } from "./env";

/** Whether tutors and assistants answer questions and mark work. Off when the setting is missing. The client decides. */
export const hasStaffHelp = (): boolean => readEnv(process.env).STAFF_HELP ?? false;
