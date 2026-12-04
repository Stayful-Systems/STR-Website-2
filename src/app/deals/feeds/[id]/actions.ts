"use server";

import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getFeed } from "@/lib/member-feeds/store";
import { insertUnlockEvent, openAndLog } from "@/lib/member-feeds/unlock-log";
import { openDealAction } from "../../actions";

const UUID = /^[0-9a-f-]{36}$/i;

/** The feed's unlock button: openDealAction unchanged, then (only if it went through) one 'unlock' event for the success measure. */
export async function openFromFeedAction(feedId: string, formData: FormData): Promise<void> {
  const dealId = String(formData.get("id") ?? "");
  await openAndLog(
    () => openDealAction(formData),
    async () => {
      if (!UUID.test(dealId)) return;
      const supabase = await createSupabaseServerClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (!user || !(await getFeed(user.id, feedId))) return;
      await insertUnlockEvent(createAdminClient(), { profileId: user.id, feedId, dealId });
    },
  );
}
