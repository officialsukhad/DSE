import { atSignOut } from "../identity/drafts";
import { createStore } from "../identity/store";

/** The course that the tutor works on now. It stays while they move between its videos, notes, tests and tasks. */
export const chosenCourse = createStore<string | null>(null);
atSignOut(chosenCourse.reset);

export const chooseCourse = (courseId: string) => chosenCourse.set(courseId);
