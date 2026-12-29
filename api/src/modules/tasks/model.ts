import { Schema, model, Types } from "mongoose";

/**
 * Tarea del local para una o varias personas del personal. Con varias, es una sola tarea compartida:
 * la da por hecha cualquiera. Sin personas, es para quien pueda. Fecha y hora limite van en hora de
 * la tienda, como texto ("YYYY-MM-DD", "HH:mm"), igual que los turnos (shifts/model.ts).
 */
export interface TaskDoc {
  _id: Types.ObjectId;
  title: string;
  details?: string;
  assigneeIds: Types.ObjectId[];
  /** Las que hay que hacer antes: hasta que no esten todas hechas, esta no se puede dar por hecha. */
  dependsOnIds: Types.ObjectId[];
  dueDate?: string;
  dueTime?: string; // solo con dueDate
  important: boolean;
  createdByName: string; // copia, como en Shift
  doneAt?: Date;
  doneByName?: string;
  createdAt: Date;
  updatedAt: Date;
}

const taskSchema = new Schema<TaskDoc>({
  title: { type: String, required: true, trim: true, maxlength: 100 },
  details: { type: String, trim: true, maxlength: 1000 },
  assigneeIds: { type: [{ type: Schema.Types.ObjectId, ref: "StaffUser" }], default: [] },
  dependsOnIds: { type: [{ type: Schema.Types.ObjectId, ref: "Task" }], default: [] },
  dueDate: { type: String },
  dueTime: { type: String },
  important: { type: Boolean, default: false },
  createdByName: { type: String, required: true },
  doneAt: { type: Date },
  doneByName: { type: String },
  createdAt: { type: Date, default: () => new Date() },
  updatedAt: { type: Date, default: () => new Date() },
});
taskSchema.index({ doneAt: 1, dueDate: 1 });

export const Task = model<TaskDoc>("Task", taskSchema);
