const format: Intl.DateTimeFormatOptions = {
  day: "2-digit",
  month: "short",
  year: "numeric",
};

const date = (epoch: number) =>
  new Date(epoch * 1000).toLocaleDateString("en-AU", format);
const date_time = { date, format };

export default date_time;
