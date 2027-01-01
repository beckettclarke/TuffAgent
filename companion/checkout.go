package main

import (
	"slices"
	"strings"
)

// Cards and addresses from 1Password, for the extension's fill_saved tool (checkout.js).
//
// They aren't saved for a website, as logins are, so nothing here can tell which shop is the
// right one: that is the user's to say, each time, before the extension asks for one. What is
// held to here: https pages only, and only an item that was offered. The list has no card
// number but its last four digits.

// The most of them that are read: each is a question of its own to the app.
const maxSaved = 40

func (o *onePassword) cards(urls []string) (object, error) {
	if !safePages(urls) {
		return nil, fail("Cards and addresses are only filled in on https pages.")
	}
	if _, err := o.items(); err != nil {
		return nil, err
	}
	found := []object{}
	for _, item := range o.saved[:min(len(o.saved), maxSaved)] {
		fields, err := o.fields(item)
		if err != nil {
			return nil, err
		}
		kind, values := detailsOf(item, fields)
		one := object{"id": item.key(), "kind": kind, "title": item.title}
		if kind == "card" {
			number := text(values, "number")
			if len(number) < 12 {
				continue
			}
			one["detail"] = "ending " + number[len(number)-4:]
		} else {
			if text(values, "line1") == "" {
				continue
			}
			one["detail"] = text(values, "line1")
		}
		o.offered[item.key()] = true
		found = append(found, one)
	}
	return object{"saved": found}, nil
}

func (o *onePassword) details(key string, urls []string) (object, error) {
	if _, err := o.items(); err != nil {
		return nil, err
	}
	i := slices.IndexFunc(o.saved, func(l login) bool { return l.key() == key })
	if !o.offered[key] || i < 0 {
		return nil, fail("That wasn’t offered for this page.")
	}
	if !safePages(urls) {
		return nil, fail("Cards and addresses are only filled in on https pages.")
	}
	fields, err := o.fields(o.saved[i])
	if err != nil {
		return nil, err
	}
	_, values := detailsOf(o.saved[i], fields)
	return values, nil
}

// What a checkout can ask for, by the names checkout.js has for it.
func detailsOf(item login, fields []object) (kind string, out object) {
	out = object{}
	put := func(key, value string) {
		if value = strings.TrimSpace(value); value != "" && out[key] == nil {
			out[key] = value
		}
	}
	// By the id 1Password gives its own fields, or else the first of a type.
	by := func(ids []string, kinds ...string) string {
		for _, id := range ids {
			for _, f := range fields {
				if text(f, "id") == id && strings.TrimSpace(text(f, "value")) != "" {
					return text(f, "value")
				}
			}
		}
		for _, f := range fields {
			if slices.Contains(kinds, text(f, "fieldType")) && strings.TrimSpace(text(f, "value")) != "" {
				return text(f, "value")
			}
		}
		return ""
	}
	if item.category == "CreditCard" {
		put("name", by([]string{"cardholder"}))
		put("number", digits(by([]string{"ccnum"}, "CreditCardNumber")))
		put("csc", digits(by([]string{"cvv"})))
		month, year := monthYear(by([]string{"expiry"}))
		put("month", month)
		put("year", year)
		return "card", out
	}
	put("name", strings.Join(strings.Fields(by([]string{"firstname"})+" "+by([]string{"lastname"})), " "))
	put("email", by([]string{"email"}, "Email"))
	put("phone", by([]string{"defphone", "cellphone", "homephone", "busphone"}, "Phone"))
	put("company", by([]string{"company"}))
	for _, f := range fields {
		details, _ := f["details"].(object)
		content, _ := details["content"].(object)
		if text(f, "fieldType") != "Address" || text(content, "street") == "" {
			continue
		}
		first, rest, _ := strings.Cut(strings.TrimSpace(text(content, "street")), "\n")
		put("line1", first)
		put("line2", strings.Join(strings.Fields(rest), " "))
		put("city", text(content, "city"))
		put("state", text(content, "state"))
		put("postal", text(content, "zip"))
		put("country", text(content, "country"))
		break
	}
	return "address", out
}

func digits(s string) string {
	return strings.Map(func(r rune) rune {
		if r < '0' || r > '9' {
			return -1
		}
		return r
	}, s)
}

// 1Password writes it as 03/2028 in one place and as 202803 in another.
func monthYear(s string) (month, year string) {
	if all := digits(s); len(all) == 6 {
		if strings.HasPrefix(all, "20") && (len(s) == 6 || s[4] < '0' || s[4] > '9') {
			return all[4:], all[:4]
		}
		return all[:2], all[2:]
	} else if len(all) == 4 {
		return all[:2], "20" + all[2:]
	}
	before, after, ok := strings.Cut(s, "/")
	if before, after = digits(before), digits(after); ok && len(before) == 1 && len(after) >= 2 {
		return "0" + before, "20" + after[len(after)-2:]
	}
	return "", ""
}
