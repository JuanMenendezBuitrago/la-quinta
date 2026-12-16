/**
 * Cumpleaños de los clientes: solo dia y mes (sin el año). El cliente lo indica una vez, al darse de
 * alta (verifyOtp) o desde su cuenta (setMyBirthday); despues solo lo cambia el personal
 * (setCustomerBirthday).
 */
export interface Birthday {
  month: number;
  day: number;
}

/** Dias de cada mes; febrero con 29 (sin año, el 29 de febrero es valido). */
const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** Comprueba mes (1-12) y dia (que exista en ese mes). Lanza con un mensaje para el usuario. */
export function validBirthday(month: number, day: number): Birthday {
  if (!Number.isInteger(month) || month < 1 || month > 12) throw new Error("Mes de cumpleaños no valido");
  if (!Number.isInteger(day) || day < 1 || day > DAYS_IN_MONTH[month - 1]!) throw new Error("Ese dia no existe en ese mes");
  return { month, day };
}
