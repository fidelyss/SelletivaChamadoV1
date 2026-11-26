import { ConfidentialClientApplication, CryptoProvider } from "@azure/msal-node";
import { env } from "../env";

/**
 * Microsoft Entra ID (Azure AD) — usado para:
 *  1) login dos usuários (SSO, fluxo authorization code + PKCE, permissões delegadas);
 *  2) token de aplicativo para a Graph API (ler a caixa de chamados, enviar e-mails, buscar departamento).
 */
let cca: ConfidentialClientApplication | null = null;

export function getMsalClient(): ConfidentialClientApplication {
  if (!env.entraConfigured) throw new Error("Entra ID não configurado (ENTRA_TENANT_ID/CLIENT_ID/CLIENT_SECRET)");
  cca ??= new ConfidentialClientApplication({
    auth: {
      clientId: env.ENTRA_CLIENT_ID,
      authority: `https://login.microsoftonline.com/${env.ENTRA_TENANT_ID}`,
      clientSecret: env.ENTRA_CLIENT_SECRET,
    },
  });
  return cca;
}

export const LOGIN_SCOPES = ["openid", "profile", "email", "User.Read"];
export const loginRedirectUri = () => `${env.API_URL}/api/auth/microsoft/callback`;

export const cryptoProvider = new CryptoProvider();

/** Token de aplicativo (client credentials) para a Microsoft Graph. */
export async function getGraphAppToken(): Promise<string> {
  const result = await getMsalClient().acquireTokenByClientCredential({
    scopes: ["https://graph.microsoft.com/.default"],
  });
  if (!result?.accessToken) throw new Error("Não foi possível obter token da Graph API");
  return result.accessToken;
}
