import { prisma } from "../../db";
import { env } from "../../env";

/** Busca (ou cria) o departamento pelo nome, sem diferenciar maiúsculas/minúsculas. */
export async function findOrCreateDepartment(name: string | null | undefined): Promise<string | null> {
  const clean = name?.trim();
  if (!clean) return null;
  const existing = await prisma.department.findFirst({
    where: { name: { equals: clean, mode: "insensitive" } },
  });
  if (existing) return existing.id;
  const created = await prisma.department.create({ data: { name: clean } });
  return created.id;
}

export interface DirectoryProfile {
  email: string;
  name?: string | null;
  department?: string | null;
  jobTitle?: string | null;
  entraOid?: string | null;
}

/**
 * Cria ou atualiza o usuário a partir do e-mail / perfil do Entra ID.
 * Novos usuários entram como Solicitante; o papel é alterado pelo admin.
 * O departamento do Entra só é aplicado se o usuário ainda não tiver um definido manualmente.
 */
export async function upsertUserFromProfile(profile: DirectoryProfile) {
  const email = profile.email.trim().toLowerCase();
  const existing = await prisma.user.findFirst({
    where: profile.entraOid ? { OR: [{ email }, { entraOid: profile.entraOid }] } : { email },
  });
  const departmentId = await findOrCreateDepartment(profile.department);

  if (existing) {
    return prisma.user.update({
      where: { id: existing.id },
      data: {
        email,
        name: profile.name?.trim() || existing.name,
        jobTitle: profile.jobTitle ?? existing.jobTitle,
        entraOid: profile.entraOid ?? existing.entraOid,
        departmentId: existing.departmentId ?? departmentId,
      },
      include: { department: true },
    });
  }

  return prisma.user.create({
    data: {
      email,
      // e-mails em BOOTSTRAP_ADMIN_EMAILS já entram como administradores no primeiro login
      role: env.bootstrapAdminEmails.includes(email) ? "ADMIN" : "REQUESTER",
      name: profile.name?.trim() || email.split("@")[0] || email,
      jobTitle: profile.jobTitle ?? null,
      entraOid: profile.entraOid ?? null,
      departmentId,
    },
    include: { department: true },
  });
}
