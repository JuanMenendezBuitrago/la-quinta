/** Cumpleaños de los clientes: dia y mes, sin año (ver api/src/modules/users/birthday.ts). */
export interface Birthday {
  month: number;
  day: number;
}

export const MONTH_NAMES = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "octubre",
  "noviembre",
  "diciembre",
];

/** Dias de un mes (febrero con 29: sin año, el 29 es valido). */
export function daysInMonth(month: number | null | undefined) {
  return month ? [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1] ?? 31 : 31;
}

/** "14 de marzo". */
export function formatBirthday(birthday: Birthday | null | undefined) {
  return birthday ? `${birthday.day} de ${MONTH_NAMES[birthday.month - 1]}` : "";
}
