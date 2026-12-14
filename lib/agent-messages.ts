/**
 * Delivery agent conversations.
 *
 * These read the same message_threads and messages tables as every other
 * conversation on the platform, which is the point: moderation,
 * immutability and the admin flagging queue all apply without a second
 * implementation of any of them.
 */

import { sessionClient, isConfigured } from "@/lib/supabase-server";

export interface AgentThread {
  id: string;
  subject: string | null;
  last_message_at: string | null;
  /** Whoever asked: a company's trading name, a shopper's name, or a fallback. */
  asker: string;
  unread: number;
}

export interface ThreadMessage {
  id: string;
  sender_id: string;
  sender_company_id: string | null;
  sender_carrier_id: string | null;
  body: string;
  created_at: string;
  withheld: boolean;
  mine: boolean;
}

/** Every conversation this agent is in, newest first. */
export async function myAgentThreads(): Promise<AgentThread[]> {
  if (!isConfigured()) return [];
  const supabase = await sessionClient();

  const { data, error } = await supabase.rpc("my_agent_threads");
  if (error) {
    console.error("[agent-messages] could not load threads:", error.message);
    return [];
  }
  return (data as unknown as AgentThread[]) ?? [];
}

/**
 * One conversation, as a party should see it.
 *
 * Read through thread_messages rather than straight off the table, because
 * that function is what replaces a withheld message with a notice while
 * still showing the sender their own words.
 */
export async function threadMessages(threadId: string): Promise<ThreadMessage[]> {
  if (!isConfigured()) return [];
  const supabase = await sessionClient();

  const { data, error } = await supabase.rpc("thread_messages", {
    p_thread_id: threadId,
  });
  if (error) {
    console.error("[agent-messages] could not load the thread:", error.message);
    return [];
  }
  return (data as unknown as ThreadMessage[]) ?? [];
}
