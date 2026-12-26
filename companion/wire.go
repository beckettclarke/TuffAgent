package main

import (
	"bufio"
	"bytes"
	"encoding/binary"
	"io"
	"net"
	"os"
	"time"
)

// The next line that has something in it. An unfinished one at the end is dropped, and one
// longer than anything we would send is an error.
func readLine(r *bufio.Reader) ([]byte, error) {
	var line []byte
	for {
		part, err := r.ReadSlice('\n')
		line = append(line, part...)
		if len(line) > maxMessage+1 {
			return nil, fail("That message is too long.")
		}
		if err == bufio.ErrBufferFull {
			continue
		}
		if err != nil {
			return nil, err
		}
		if line = bytes.TrimRight(line, "\r\n"); len(line) > 0 {
			return line, nil
		}
		line = nil
	}
}

// The browser's framing: a four-byte length in the machine's byte order, then JSON.
func packFrame(json []byte) []byte {
	return append(binary.NativeEndian.AppendUint32(nil, uint32(len(json))), json...)
}
func readFrame(r io.Reader) ([]byte, error) {
	var head [4]byte
	if _, err := io.ReadFull(r, head[:]); err != nil {
		return nil, err
	}
	size := binary.NativeEndian.Uint32(head[:])
	if size > 64<<20 {
		return nil, fail("The browser sent something that isn’t a message.")
	}
	body := make([]byte, size)
	_, err := io.ReadFull(r, body)
	return body, err
}

// A socket in the file system: all three systems have them, and nothing on the network can reach one.
func listenAt(path string) (net.Listener, error) {
	// 104 bytes on macOS, 108 elsewhere, with the zero at the end.
	if len(path) > 103 {
		return nil, fail("The path %s is too long for a socket. Set TUFFAGENT_HOME to a shorter folder.", path)
	}
	_ = os.Remove(path)
	door, err := listenPrivately(path)
	if err != nil {
		return nil, fail("Couldn’t listen on %s: %v", path, err)
	}
	return door, nil
}
func dial(path string) (net.Conn, error) { return net.DialTimeout("unix", path, 5*time.Second) }

// An error when the other end is gone, or stopped reading for a while.
func sendLine(c net.Conn, line []byte) error {
	_ = c.SetWriteDeadline(time.Now().Add(5 * time.Second))
	_, err := c.Write(append(line, '\n'))
	return err
}
