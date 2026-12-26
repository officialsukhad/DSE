import { MaterialsServer } from "./materials-server";

/**
 * Answers the requests of S05 to S07 as docs/contracts/s05-s07-learning.md says, for what a real server cannot be told to do.
 * It checks every request and reply with the shared schemas. It proves what the pages do, and nothing about the real server.
 */
export class LearningServer extends MaterialsServer {}
