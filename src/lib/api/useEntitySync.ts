import { useCallback, useEffect, useMemo, useRef } from 'react';
import { dbSync } from './syncService';

// Quantos módulos ainda têm alterações não confirmadas pelo banco (usado no aviso ao fechar/recarregar a página)
const pendentes = new Set<string>();
export const temAlteracoesPendentes = () => pendentes.size > 0;

const ESPERA_REENVIO_MS = 5000;

/**
 * Persistência automática no Neon (rede de segurança).
 * As telas principais já gravam direto no banco e esperam a confirmação (ver gravarNoBanco no store);
 * este hook envia o que ainda não foi confirmado e tenta de novo sozinho quando a internet falha.
 * `epoch` muda a cada carga inicial (login) e refaz a linha de base sem gravar nada.
 */
export function useEntitySync<T extends { id: string }>(
  module: string,
  items: T[],
  epoch: number,
  onResult: (module: string, ok: boolean, message?: string) => void,
) {
  const last = useRef<Map<string, string>>(new Map());
  const baseEpoch = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const onResultRef = useRef(onResult);
  onResultRef.current = onResult;
  const enviando = useRef(false);

  const atualizarPendencia = useCallback(() => {
    const atual = itemsRef.current;
    const ids = new Set(atual.map(i => i.id));
    const mudou = atual.some(i => last.current.get(i.id) !== JSON.stringify(i)) || [...last.current.keys()].some(id => !ids.has(id));
    if (mudou && baseEpoch.current !== 0) pendentes.add(module); else pendentes.delete(module);
    return mudou;
  }, [module]);

  const enviar = useCallback(async () => {
    if (enviando.current) { clearTimeout(timer.current); timer.current = setTimeout(enviar, 400); return; }
    const epochEnvio = baseEpoch.current;
    const atual = itemsRef.current;
    const current = new Map(atual.map(i => [i.id, JSON.stringify(i)]));
    const upserts = atual.filter(i => last.current.get(i.id) !== current.get(i.id));
    const deletes = [...last.current.keys()].filter(id => !current.has(id));
    if (!upserts.length && !deletes.length) { pendentes.delete(module); return; }
    enviando.current = true;
    try {
      const failed = new Set<string>(); let firstError = '';
      for (let i = 0; i < Math.max(upserts.length, 1); i += 250) {
        const r = await dbSync(module, upserts.slice(i, i + 250), i === 0 ? deletes : []);
        r.errors?.forEach(e => { failed.add(e.id); if (!firstError) firstError = e.error; });
      }
      if (baseEpoch.current !== epochEnvio) return; // saiu/entrou de novo no meio do envio
      upserts.forEach(i => { if (!failed.has(i.id)) last.current.set(i.id, current.get(i.id)!); });
      deletes.forEach(id => { if (!failed.has(id)) last.current.delete(id); });
      onResultRef.current(module, failed.size === 0, firstError || undefined);
    } catch (e: any) {
      // falha de conexão: avisa e tenta de novo sozinho em alguns segundos
      if (baseEpoch.current !== epochEnvio) return;
      onResultRef.current(module, false, e?.message || 'Sem conexão com o servidor. Tentando salvar de novo...');
      clearTimeout(timer.current);
      timer.current = setTimeout(enviar, ESPERA_REENVIO_MS);
    } finally {
      enviando.current = false;
      atualizarPendencia();
    }
  }, [module, atualizarPendencia]);

  useEffect(() => {
    if (epoch === 0) { baseEpoch.current = 0; last.current = new Map(); clearTimeout(timer.current); pendentes.delete(module); return; }
    if (baseEpoch.current !== epoch) {
      baseEpoch.current = epoch;
      last.current = new Map(items.map(i => [i.id, JSON.stringify(i)]));
      pendentes.delete(module);
      return;
    }
    if (!atualizarPendencia()) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(enviar, 350);
  }, [items, epoch, module, enviar, atualizarPendencia]);

  useEffect(() => () => { clearTimeout(timer.current); pendentes.delete(module); }, [module]);

  /** Registros que a tela já gravou e o banco confirmou: não precisam ser enviados de novo. */
  const marcarSalvos = useCallback((salvos: T[]) => {
    salvos.forEach(i => last.current.set(i.id, JSON.stringify(i)));
  }, []);
  /** Registros que a tela já excluiu no banco. */
  const marcarExcluidos = useCallback((ids: string[]) => {
    ids.forEach(id => last.current.delete(id));
  }, []);

  return useMemo(() => ({ marcarSalvos, marcarExcluidos }), [marcarSalvos, marcarExcluidos]);
}
