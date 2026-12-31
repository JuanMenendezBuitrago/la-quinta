<template>
  <section class="due" aria-label="A cobrar desde la última paga">
    <p v-if="error" class="muted note">{{ error.graphQLErrors?.[0]?.message ?? "No se pudo calcular lo que se le debe." }}</p>
    <p v-else-if="!result" class="muted note">Calculando lo que se le debe…</p>
    <p v-else-if="!due" class="muted note">Pon la fecha de su «Última paga» en Datos para ver lo que se le debe.</p>
    <template v-else>
      <span class="muted note">A cobrar desde la última paga ({{ paidLabel }})</span>
      <dl class="values">
        <div>
          <dt class="muted">Salario por horas</dt>
          <dd v-if="due.hoursCents != null" class="tabular-nums">{{ formatPrice(due.hoursCents) }}</dd>
          <dd v-else class="missing">Sin tarifa por hora</dd>
        </div>
        <div>
          <dt class="muted">Bonuses</dt>
          <dd class="tabular-nums">{{ formatPrice(due.bonusesCents) }}</dd>
        </div>
      </dl>
    </template>
  </section>
</template>

<script setup lang="ts">
import { gql } from "graphql-tag";

// Lo que se le debe a una persona desde su ultima paga: horas de turnos hechos y pluses (solo gestion).
const props = defineProps<{ staffId: string }>();

interface PayDue { lastPaidDate: string; hoursCents: number | null; bonusesCents: number }

const { result, error } = useQuery<{ staffPayDue: PayDue | null }>(
  gql`
    query StaffPayDue($staffId: ID!) {
      staffPayDue(staffId: $staffId) { lastPaidDate hoursCents bonusesCents }
    }
  `,
  () => ({ staffId: props.staffId }),
  { fetchPolicy: "network-only" }
);
const due = computed(() => result.value?.staffPayDue ?? null);
const paidLabel = computed(() =>
  due.value ? new Date(`${due.value.lastPaidDate}T00:00:00Z`).toLocaleDateString("es-ES", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" }) : ""
);

function formatPrice(cents: number) {
  return cents.toLocaleString("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 });
}
</script>

<style scoped>
.due { padding: 10px 14px; border: 1px solid color-mix(in srgb, var(--accent) 45%, transparent); border-radius: 10px; background: var(--surface-alt, var(--surface)); }
.note { margin: 0; font-size: 13px; }
.values { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; margin: 6px 0 0; }
.values dt { font-size: 13px; font-weight: 600; }
.values dd { margin: 0; font-size: 22px; font-weight: 700; line-height: 1.2; }
.values dd.missing { font-size: 14px; font-weight: 600; color: var(--danger); }
</style>
