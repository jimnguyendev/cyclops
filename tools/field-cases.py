"""Extract inert label/type pairs. Never load third-party pages in the browser."""
from html.parser import HTMLParser
from urllib.request import urlopen
import json

REV = "b7ef0d669d77d2afd41ff4d51ab31becbdeff30b"
SITES = "A13 B11 C12 D11 E11 F11 G11 H11".split()


class Form(HTMLParser):
    def __init__(self):
        super().__init__()
        self.inputs = []
        self.labels = {}
        self.active = None

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "label":
            self.active = a.get("for")
        if (tag == "input" and a.get("id") and "disabled" not in a and "readonly" not in a
                and a.get("type", "text") in ("text", "email", "tel", "url")):
            self.inputs.append((a["id"], a.get("type", "text")))

    def handle_data(self, data):
        if self.active:
            self.labels[self.active] = self.labels.get(self.active, "") + data

    def handle_endtag(self, tag):
        if tag == "label":
            self.active = None

    def fields(self):
        return [dict(label=" ".join(self.labels[key].split()), type=kind)
                for key, kind in self.inputs if self.labels.get(key, "").strip()][:5]


def schema(site):
    url = f"https://raw.githubusercontent.com/formfactory-ai/formfactory/{REV}/templates/{site}.html"
    form = Form()
    with urlopen(url, timeout=15) as response:
        form.feed(response.read().decode("utf-8"))
    return dict(site=site, fields=form.fields())


if __name__ == "__main__":
    print(json.dumps([schema(site) for site in SITES], ensure_ascii=False, indent=2))
