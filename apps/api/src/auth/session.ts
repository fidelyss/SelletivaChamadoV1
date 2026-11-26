import { createHash, randomBytes } from "node:crypto";
import type { FastifyReply, FastifyRequest } from "fastify";
import { STAFF_ROLES, type Role } from "@selletiva/shared";
import { prisma } from "../db";
import { env } from "../env";
import { forbidden, unauthorized } from "../lib/errors";

export const SESSION_COOKIE = "sc_session";

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  departmentId: string | null;
  departmentName: string | null;
  jobTitle: string | null;
}

declare module "fastify" {
  interface FastifyRequest {
    user: AuthUser | null;
  }
}

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export async function createSession(reply: FastifyReply, req: FastifyRequest, userId: string) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + env.SESSION_TTL_HOURS * 3600_000);
  await prisma.session.create({
    data: {
      id: hashToken(token),
      userId,
      expiresAt,
      userAgent: req.headers["user-agent"]?.slice(0, 300) ?? null,
      ip: req.ip,
    },
  });
  await prisma.user.update({ where: { id: userId }, data: { lastLoginAt: new Date() } });
  reply.setCookie(SESSION_COOKIE, token, {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: env.isProd,
    expires: expiresAt,
  });
}

export async function destroySession(req: FastifyRequest, reply: FastifyReply) {
  const token = req.cookies[SESSION_COOKIE];
  if (token) await prisma.session.deleteMany({ where: { id: hashToken(token) } });
  reply.clearCookie(SESSION_COOKIE, { path: "/" });
}

export async function loadUser(req: FastifyRequest): Promise<AuthUser | null> {
  const token = req.cookies[SESSION_COOKIE];
  if (!token) return null;
  const session = await prisma.session.findUnique({
    where: { id: hashToken(token) },
    include: { user: { include: { department: true } } },
  });
  if (!session || session.expiresAt < new Date() || !session.user.active) return null;
  const u = session.user;
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    role: u.role,
    departmentId: u.departmentId,
    departmentName: u.department?.name ?? null,
    jobTitle: u.jobTitle,
  };
}

export function isStaff(user: Pick<AuthUser, "role"> | null): boolean {
  return !!user && STAFF_ROLES.includes(user.role);
}

export function requireUser(req: FastifyRequest): AuthUser {
  if (!req.user) throw unauthorized();
  return req.user;
}

export function requireStaff(req: FastifyRequest): AuthUser {
  const user = requireUser(req);
  if (!isStaff(user)) throw forbidden("Área restrita à equipe de TI");
  return user;
}

export function requireAdmin(req: FastifyRequest): AuthUser {
  const user = requireUser(req);
  if (user.role !== "ADMIN") throw forbidden("Área restrita a administradores");
  return user;
}

export function requireManager(req: FastifyRequest): AuthUser {
  const user = requireUser(req);
  if (user.role !== "ADMIN" && user.role !== "MANAGER") throw forbidden("Área restrita a gestores");
  return user;
}
