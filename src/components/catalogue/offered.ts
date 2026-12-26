import { courseIncludes, courseTypes } from "../../contracts/catalogue";
import { refundReasons } from "../../contracts/commerce";

/**
 * What people can choose. There are no live classes (record 0015), so what belongs to them is left out.
 * The server still knows these values. One that a course already has stays in its form, so that staff can change it.
 */
const withoutClasses = <Id extends string>(ids: readonly Id[], hidden: Id, chosen: readonly (Id | null)[] = []) =>
  ids.filter((id) => id !== hidden || chosen.includes(id));

export const offeredTypes = (chosen?: (typeof courseTypes)[number] | null) =>
  withoutClasses(courseTypes, "liveWorkshop", chosen ? [chosen] : []);
export const offeredIncludes = (chosen: readonly (typeof courseIncludes)[number][]) =>
  withoutClasses(courseIncludes, "liveClasses", chosen);
export const offeredRefundReasons = withoutClasses(refundReasons, "timetable");
