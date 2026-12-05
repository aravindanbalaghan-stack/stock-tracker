import { getSessionUser } from "@/lib/auth";
import { getIdeas, upsertIdea, deleteIdea } from "@/lib/ideasStore";

export const dynamic = "force-dynamic";

// GET            → all of the signed-in user's ideas
// POST { idea }  → add or update one idea (matched by id)
// DELETE ?id=…   → remove one idea and its screenshots
async function guard(fn) {
  const user = await getSessionUser();
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });
  try {
    return await fn(user);
  } catch (err) {
    const msg = String(err?.message || err);
    const storage = /kv|redis|upstash|not configured/i.test(msg);
    return Response.json({ error: storage ? "Couldn't reach the database" : msg }, { status: storage ? 503 : 400 });
  }
}

export async function GET() {
  return guard(async (user) => Response.json({ ideas: await getIdeas(user) }));
}

export async function POST(request) {
  return guard(async (user) => {
    const body = (await request.json().catch(() => null)) ?? {};
    if (!body.idea || typeof body.idea !== "object") throw new Error("Nothing to save");
    return Response.json({ idea: await upsertIdea(user, body.idea) });
  });
}

export async function DELETE(request) {
  return guard(async (user) => {
    const id = new URL(request.url).searchParams.get("id");
    if (!id) throw new Error("Which idea?");
    return Response.json({ ok: await deleteIdea(user, id) });
  });
}
