/**
 * " · Counts for officer training" after a course's duration and audience, for courses whose
 * completions count towards the club officer training rounds (Course.officerTraining).
 */
export function OfficerTrainingTag({ officerTraining }: { officerTraining: boolean }) {
  if (!officerTraining) return null;
  return <> · Counts for officer training</>;
}
