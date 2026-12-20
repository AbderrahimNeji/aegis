"use client";

import { createContext, useContext } from "react";
import type { Membership, User } from "@/lib/api";

export interface SessionCtx { user: User; membership: Membership; canEdit: boolean; isAdmin: boolean }
export const SessionContext = createContext<SessionCtx | null>(null);
export const useSession = () => useContext(SessionContext)!;
