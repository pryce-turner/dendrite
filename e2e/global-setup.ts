import { writeE2EState } from "./seed";

export default function globalSetup(): void {
  writeE2EState();
}
