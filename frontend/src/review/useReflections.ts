import { useSaveQueue } from "../session/useSaveQueue";
import { courseKey, type CourseId, type Reflection, type Reflections, type ReviewApi } from "./reviewApi";

type Change = { course: CourseId; reflection: Reflection | null };

/** 과목 소감을 고르는 대로 저장한다. 이력에서 없어진 과목의 소감은 저장되지 않는다. */
export function useReflections(api: ReviewApi, loaded: Reflections) {
  const { saved, waiting, error, put, retry } = useSaveQueue(loaded, ({ course, reflection }: Change) => api.save(course, reflection), ["UNKNOWN_COURSE"]);
  return {
    version: saved.version,
    courses: saved.courses.map((course) => ({ ...course, reflection: (waiting.get(courseKey(course)) ?? course).reflection })),
    /** 아직 서버에 닿지 않은 과목 수. */
    unsent: waiting.size,
    error,
    change: (course: CourseId, reflection: Reflection | null) => put(courseKey(course), { course, reflection }),
    retry,
  };
}
