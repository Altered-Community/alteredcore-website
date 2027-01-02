import { Service, inject } from '@angular/core';
import { ConfirmService } from '../ui/confirm-dialog/confirm.service';
import { ApiError, CardApiService } from './card-api.service';
import { entityLabel } from './entity-labels';
import type { DeletableResource, DeletionDependency, DeletionResult } from './models';
import { errorMessage } from './utils';

export interface DeletionRequest {
  resource: DeletableResource;
  key: string | number;
  /** What the confirmation names, e.g. a card name or a set code. */
  label: string;
  reason?: string | null;
}

export type DeletionOutcome =
  | { status: 'deleted'; result: DeletionResult }
  | { status: 'cancelled' }
  | { status: 'refused'; message: string };

/**
 * Deletes a card or a catalog entry: CardApi first checks that it can go (a dry run), then the admin confirms what
 * exactly is deleted. A refusal comes back as a message to show, never as a confirmation that then fails.
 */
@Service()
export class EntityDeletionService {
  private readonly api = inject(CardApiService);
  private readonly confirm = inject(ConfirmService);

  async run(request: DeletionRequest): Promise<DeletionOutcome> {
    const { resource, key, label } = request;
    const isCard = resource === 'prints' || resource === 'families';
    try {
      const plan = await this.api.deleteEntity(resource, key, { dryRun: true });
      const ok = await this.confirm.ask({
        title: $localize`:@@cardref.delete.title:Supprimer « ${label}:label: » ?`,
        message: this.confirmationText(plan, isCard),
        confirmLabel: $localize`:@@cardref.common.delete:Supprimer`,
        danger: true,
      });
      if (!ok) return { status: 'cancelled' };
      const result = await this.api.deleteEntity(resource, key, { reason: request.reason ?? null });
      return { status: 'deleted', result };
    } catch (err) {
      return { status: 'refused', message: this.refusalText(err, isCard) };
    }
  }

  private confirmationText(plan: DeletionResult, isCard: boolean): string {
    if (!isCard) {
      return $localize`:@@cardref.delete.confirmCatalog:Cette suppression est définitive : l’historique la conserve, mais ne permet pas de l’annuler.`;
    }
    const parts: string[] = [];
    if (plan.prints.length > 0) {
      const references = plan.prints.join(', ');
      parts.push($localize`:@@cardref.delete.confirmPrints:Édition(s) supprimée(s) : ${references}:references:.`);
    }
    if (plan.hasPublicPrints) {
      parts.push($localize`:@@cardref.delete.confirmPublic:Au moins une est publiée : elle disparaît tout de suite du site et de la recherche.`);
    }
    parts.push($localize`:@@cardref.delete.confirmUndo:Vous pourrez annuler depuis l’historique.`);
    return parts.join(' ');
  }

  private refusalText(err: unknown, isCard: boolean): string {
    if (!(err instanceof ApiError)) return errorMessage(err);
    if (err.code === 'released') {
      return isCard
        ? $localize`:@@cardref.delete.releasedCard:Suppression impossible : cette carte est déjà dans une release CardsData, donc des decks et des collections peuvent l’utiliser. Dépubliez-la plutôt.`
        : $localize`:@@cardref.delete.released:Suppression impossible : cet élément est déjà dans une release CardsData.`;
    }
    if (err.code === 'has_dependencies') {
      const list = (err.details?.['dependencies'] as DeletionDependency[] | undefined) ?? [];
      const names = list.map((d) => `${entityLabel(d.entityType)} ${d.entityKey}`).join(', ');
      return $localize`:@@cardref.delete.hasDependencies:Suppression impossible : encore utilisé par ${names}:names:. Modifiez ou supprimez d’abord ces éléments.`;
    }
    return errorMessage(err);
  }
}
