export function validateDateRange(
  from: string,
  to: string
): string | undefined {
  const fromTime = from ? Date.parse(from) : undefined;
  const toTime = to ? Date.parse(to) : undefined;

  if (
    (fromTime !== undefined && Number.isNaN(fromTime)) ||
    (toTime !== undefined && Number.isNaN(toTime))
  ) {
    return '日期格式无效';
  }

  if (fromTime !== undefined && toTime !== undefined && fromTime > toTime) {
    return '开始时间不能晚于结束时间';
  }

  return undefined;
}
