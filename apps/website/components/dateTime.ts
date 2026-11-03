const format: Intl.DateTimeFormatOptions = {
  day: "2-digit",
  month: "short",
  year: "numeric",
};

const date = (epoch: string) =>
  new Date(epoch).toLocaleDateString("en-AU", format);
const date_time = { date, format };

export default date_time;
