import { randomBytes } from "node:crypto";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { prisma } from "../db";
import { env } from "../env";
import { badRequest, notFound, unauthorized } from "../lib/errors";
import { verifyPassword } from "../lib/password";
import { upsertUserFromProfile } from "../modules/users/service";
import { cryptoProvider, getMsalClient, LOGIN_SCOPES, loginRedirectUri } from "./entra";
import { createSession, destroySession, requireUser } from "./session";

const OAUTH_COOKIE = "sc_oauth";

export const authRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get("/config", async () => ({
    microsoft: env.entraConfigured,
    devLogin: env.devLoginEnabled,
    local: true,
  }));

  app.get("/me", async (req) => {
    const user = requireUser(req);
    return user;
  });

  app.post("/logout", async (req, reply) => {
    await destroySession(req, reply);
    return { ok: true };
  });

  /* ---------------- SSO Microsoft (authorization code + PKCE) ---------------- */

  app.get(
    "/microsoft",
    { schema: { querystring: z.object({ returnTo: z.string().optional() }) } },
    async (req, reply) => {
      if (!env.entraConfigured) throw badRequest("Login Microsoft não configurado");
      const { verifier, challenge } = await cryptoProvider.generatePkceCodes();
      const state = randomBytes(16).toString("base64url");
      const returnTo = req.query.returnTo?.startsWith("/") ? req.query.returnTo : "/";
      reply.setCookie(OAUTH_COOKIE, JSON.stringify({ state, verifier, returnTo }), {
        path: "/api/auth",
        httpOnly: true,
        sameSite: "lax",
        secure: env.isProd,
        signed: true,
        maxAge: 600,
      });
      const url = await getMsalClient().getAuthCodeUrl({
        scopes: LOGIN_SCOPES,
        redirectUri: loginRedirectUri(),
        state,
        codeChallenge: challenge,
        codeChallengeMethod: "S256",
        prompt: "select_account",
      });
      return reply.redirect(url);
    },
  );

  app.get(
    "/microsoft/callback",
    {
      schema: {
        querystring: z.object({
          code: z.string().optional(),
          state: z.string().optional(),
          error: z.string().optional(),
          error_description: z.string().optional(),
        }),
      },
    },
    async (req, reply) => {
      const failRedirect = (msg: string) =>
        reply.redirect(`${env.APP_URL}/login?erro=${encodeURIComponent(msg)}`);

      if (req.query.error) return failRedirect(req.query.error_description ?? req.query.error);

      const raw = req.cookies[OAUTH_COOKIE];
      const unsigned = raw ? req.unsignCookie(raw) : null;
      reply.clearCookie(OAUTH_COOKIE, { path: "/api/auth" });
      if (!unsigned?.valid || !unsigned.value) return failRedirect("Sessão de login expirada. Tente novamente.");

      const saved = JSON.parse(unsigned.value) as { state: string; verifier: string; returnTo: string };
      if (!req.query.code || req.query.state !== saved.state) return failRedirect("Login inválido. Tente novamente.");

      const result = await getMsalClient().acquireTokenByCode({
        code: req.query.code,
        scopes: LOGIN_SCOPES,
        redirectUri: loginRedirectUri(),
        codeVerifier: saved.verifier,
      });

      const claims = (result.idTokenClaims ?? {}) as Record<string, string | undefined>;
      // Perfil completo (departamento/cargo) via Graph com o token delegado do próprio usuário
      let profile: { mail?: string; userPrincipalName?: string; displayName?: string; department?: string; jobTitle?: string } = {};
      try {
        const res = await fetch(
          "https://graph.microsoft.com/v1.0/me?$select=displayName,mail,userPrincipalName,department,jobTitle",
          { headers: { Authorization: `Bearer ${result.accessToken}` } },
        );
        if (res.ok) profile = (await res.json()) as typeof profile;
      } catch (err) {
        req.log.warn({ err }, "Falha ao buscar perfil na Graph");
      }

      const email = (profile.mail ?? claims.email ?? claims.preferred_username ?? profile.userPrincipalName ?? "")
        .trim()
        .toLowerCase();
      if (!email) return failRedirect("Sua conta Microsoft não tem e-mail associado.");

      const user = await upsertUserFromProfile({
        email,
        name: profile.displayName ?? claims.name,
        department: profile.department,
        jobTitle: profile.jobTitle,
        entraOid: claims.oid ?? result.uniqueId,
      });
      if (!user.active) return failRedirect("Seu acesso está desativado. Procure a TI.");

      await createSession(reply, req, user.id);
      return reply.redirect(`${env.APP_URL}${saved.returnTo || "/"}`);
    },
  );

  /* ---------------- Login local (admin de emergência) ---------------- */

  app.post(
    "/local",
    {
      config: { rateLimit: { max: 5, timeWindow: "5 minutes" } },
      schema: { body: z.object({ email: z.email(), password: z.string().min(1).max(200) }) },
    },
    async (req, reply) => {
      const user = await prisma.user.findUnique({ where: { email: req.body.email.toLowerCase() } });
      const ok = user?.passwordHash && user.active && (await verifyPassword(req.body.password, user.passwordHash));
      if (!user || !ok) throw unauthorized("E-mail ou senha inválidos");
      await createSession(reply, req, user.id);
      return { ok: true };
    },
  );

  /* ---------------- Login de desenvolvimento ---------------- */

  app.get("/dev-users", async () => {
    if (!env.devLoginEnabled) throw notFound();
    return prisma.user.findMany({
      where: { active: true },
      select: { id: true, name: true, email: true, role: true, department: { select: { name: true } } },
      orderBy: [{ role: "desc" }, { name: "asc" }],
    });
  });

  app.post("/dev-login", { schema: { body: z.object({ userId: z.string() }) } }, async (req, reply) => {
    if (!env.devLoginEnabled) throw notFound();
    const user = await prisma.user.findUnique({ where: { id: req.body.userId } });
    if (!user) throw notFound("Usuário não encontrado");
    await createSession(reply, req, user.id);
    return { ok: true };
  });
};
