package main

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestCardsAndAddressesAreListedWithoutNumbersAndGivenOnlyOnceOffered(t *testing.T) {
	app := newOnePassword("Me", func(request []byte) ([]byte, error) {
		envelope := struct{ Payload []byte }{}
		if json.Unmarshal(request, &envelope) != nil {
			t.Error(string(request))
		}
		body, reply := string(envelope.Payload), `"1"`
		switch {
		case strings.Contains(body, `"VaultsList"`):
			reply = `[{"id":"v"}]`
		case strings.Contains(body, `"ItemsList"`):
			reply = `[{"id":"c","title":"Visa","category":"CreditCard","state":"active"},{"id":"gone","title":"Old","category":"CreditCard","state":"archived"},
				{"id":"i","title":"Home","category":"Identity","state":"active"},{"id":"bare","title":"Bare","category":"Identity","state":"active"},{"id":"l","title":"Login","category":"Login","state":"active"}]`
		case strings.Contains(body, `"item_id":"c"`):
			reply = `{"fields":[{"id":"cardholder","fieldType":"Text","value":"Ada"},{"id":"ccnum","fieldType":"CreditCardNumber","value":"4242 4242 4242 4242"},{"id":"cvv","fieldType":"Concealed","value":"737"},{"id":"expiry","fieldType":"MonthYear","value":"203103"},{"id":"pin","fieldType":"Concealed","value":"9999"}]}`
		case strings.Contains(body, `"item_id":"i"`):
			reply = `{"fields":[{"id":"firstname","fieldType":"Text","value":"Ada"},{"id":"lastname","fieldType":"Text","value":"Lovelace"},{"id":"address","fieldType":"Address","value":"","details":{"type":"Address","content":{"street":"12 Engine Street\nUnit 5","city":"Toronto","country":"ca","zip":"M5V","state":"ON"}}}]}`
		case strings.Contains(body, `"ItemsGet"`):
			reply = `{"fields":[]}`
		}
		return encode(object{"success": true, "payload": []byte(strings.Trim(reply, `"`))})
	})
	shop := []string{"https://shop.test/pay"}
	if _, err := app.details("v/c", shop); err == nil {
		t.Error("given before it was offered")
	}
	if _, err := app.cards([]string{"http://shop.test/"}); err == nil {
		t.Error("offered off https")
	}
	got, err := app.cards(shop)
	all, _ := got["saved"].([]object)
	if err != nil || len(all) != 2 || text(all[0], "detail") != "ending 4242" || text(all[1], "detail") != "12 Engine Street" || strings.Contains(pretty(got), "4242 4242") || strings.Contains(pretty(got), "424242") {
		t.Fatal(pretty(got), err)
	}
	card, err := app.details("v/c", shop)
	if err != nil || text(card, "number") != "4242424242424242" || text(card, "month") != "03" || text(card, "year") != "2031" || text(card, "csc") != "737" || strings.Contains(pretty(card), "9999") {
		t.Error(pretty(card), err)
	}
	home, err := app.details("v/i", shop)
	if err != nil || text(home, "name") != "Ada Lovelace" || text(home, "line2") != "Unit 5" || text(home, "postal") != "M5V" {
		t.Error(pretty(home), err)
	}
	if _, err := app.get("v/c", shop, []string{"username"}); err == nil {
		t.Error("a card isn’t a login")
	}
	if _, err := app.details("v/c", []string{"http://shop.test/"}); err == nil {
		t.Error("given off https")
	}
}

func TestExpiryDates(t *testing.T) {
	for in, want := range map[string]string{"203103": "03 2031", "03/2031": "03 2031", "2031/03": "03 2031", "03/31": "03 2031", "3/2031": "03 2031", "122031": "12 2031", "": " ", "soon": " "} {
		if month, year := monthYear(in); month+" "+year != want {
			t.Errorf("%q: %s %s", in, month, year)
		}
	}
}
