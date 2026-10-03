import type route from "./+layout";

export default function AccountLayout(
  props: typeof route.get.Page & { children: any },
) {
  return <section>
    <span id="virtual-group-layout">{props.layout}</span>
    {props.children}
  </section>;
}
