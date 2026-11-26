-- DRE Altamira | Migração: perfil "Professor(a) de AEE" (papel professor_aee)
-- Opcional: a API já aplica esta mesma alteração sozinha na primeira vez que um usuário
-- Professor(a) de AEE é salvo. Pode ser executada no SQL Editor do Neon quantas vezes quiser (idempotente).
BEGIN;
ALTER TABLE app_users DROP CONSTRAINT IF EXISTS app_users_papel_check;
ALTER TABLE app_users ADD CONSTRAINT app_users_papel_check
  CHECK (papel IN ('nucleo_diretor','nucleo_tecnico','diretor_escola','secretaria_escola','professor_aee'));
ALTER TABLE app_users DROP CONSTRAINT IF EXISTS escola_ou_nucleo;
ALTER TABLE app_users ADD CONSTRAINT escola_ou_nucleo CHECK (
  (papel IN ('diretor_escola','secretaria_escola','professor_aee') AND escola_id IS NOT NULL) OR
  (papel IN ('nucleo_diretor','nucleo_tecnico') AND escola_id IS NULL)
);
COMMIT;
