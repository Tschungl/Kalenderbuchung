import type { Language } from "@prisma/client";
import type { DefaultSession } from "next-auth";

declare module "next-auth" {
  interface Session {
    user: { id: string; language: Language } & DefaultSession["user"];
  }
  /** Aus der Datenbank, siehe User in prisma/schema.prisma */
  interface User {
    language?: Language;
  }
}
