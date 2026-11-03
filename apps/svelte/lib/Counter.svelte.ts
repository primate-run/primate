interface Counter {
  count: number;
}

const counter = $state<Counter>({
  count: 0,
});

export default counter;
