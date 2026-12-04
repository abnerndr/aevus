import { z } from "zod";

const email = z.string()
  .trim()
  .toLowerCase()
  .max(254, "Informe um e-mail de até 254 caracteres.")
  .email("Informe um e-mail válido.");

const password = z.string()
  .max(128, "Use até 128 caracteres na senha.")
  .refine((value) => value.isWellFormed(), "Informe uma senha válida.");

export const loginSchema = z.strictObject({
  email,
  password: password.min(1, "Informe sua senha."),
});

export const registrationSchema = z.strictObject({
  name: z.string()
    .trim()
    .min(1, "Informe seu nome.")
    .max(100, "Use até 100 caracteres no nome.")
    .refine((value) => !value.includes("\0"), "Informe um nome válido."),
  email,
  password: password.min(8, "Use pelo menos 8 caracteres na senha."),
});

export const userRoleSchema = z.enum({
  seller: "seller",
  admin: "admin",
}, "Selecione o papel do usuário.");

export const adminCreateUserSchema = registrationSchema.extend({
  role: userRoleSchema,
});

export type LoginInput = z.infer<typeof loginSchema>;
export type RegistrationInput = z.infer<typeof registrationSchema>;
export type AdminCreateUserInput = z.infer<typeof adminCreateUserSchema>;
export type UserRole = z.infer<typeof userRoleSchema>;

export type ManagedUser = {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  createdAt: string;
};
