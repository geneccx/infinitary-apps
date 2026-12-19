import type { TaskDelivery } from "../../src/core/storage/taskRecords";
import type { TaskService } from "../../src/core/tasks/taskService";
import type { DeliveryObservation, TaskWriter } from "../../src/core/tasks/taskWriter";

/**
 * Deliberate fixture injection of saved facts, including older mixed records.
 * Product code cannot call this private transactional primitive: it uses
 * the evidence, permission, validation and execution operations instead.
 * Keeping fixture injection explicit avoids granting the product a broad writer.
 *
 * The write takes the database's write lock before it reads (`BEGIN
 * IMMEDIATE`), because a journey may age a fact in a running app's database
 * (`e2e-writer-ok`, docs/e2e-contracts.md "One writer once the app runs").
 * A transaction that reads first and writes second is refused at once, with no
 * busy wait, whenever the app holds the write lock at that moment: an alpha's
 * check-refresh journey failed with "database is locked" that way. Taking the
 * lock first waits out the app's write instead. Inside an open transaction it
 * is a savepoint, as before.
 */
export function seedDelivery(
  tasks: TaskService,
  id: string,
  saved: Partial<TaskDelivery>,
  event?: DeliveryObservation,
): void {
  const { writer } = tasks as unknown as { writer: TaskWriter };
  writer.db.transaction(() => writer.writeDeliveryRecords(id, saved, event)).immediate();
}

/**
 * A crewmate's progress lines, written as the one writer writes each
 * (`noteProgress`): the event, the other tasks it concerns and the
 * timeline's fold past its cap, all through `TaskWriter.addEvent`, in one
 * write. It leaves out what `noteProgress` does around each line, reading
 * the task's whole record and stamping its update time, which made a seed
 * of a long record's 900,000 lines take minutes.
 */
export function seedProgressLines(
  tasks: TaskService,
  lines: readonly { taskId: string; at: number; text: string }[],
): void {
  const { writer } = tasks as unknown as { writer: TaskWriter };
  writer.write(() => {
    for (const line of lines)
      writer.addEvent({ ...line, actor: "crewmate", kind: "progress", feed: false });
  })();
}
