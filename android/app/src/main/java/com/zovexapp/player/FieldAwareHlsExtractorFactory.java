package com.zovexapp.player;

import android.net.Uri;
import androidx.annotation.Nullable;
import androidx.media3.common.DataReader;
import androidx.media3.common.Format;
import androidx.media3.common.MimeTypes;
import androidx.media3.common.util.ParsableByteArray;
import androidx.media3.common.util.TimestampAdjuster;
import androidx.media3.container.NalUnitUtil;
import androidx.media3.exoplayer.analytics.PlayerId;
import androidx.media3.exoplayer.hls.HlsExtractorFactory;
import androidx.media3.exoplayer.hls.HlsMediaChunkExtractor;
import androidx.media3.extractor.Extractor;
import androidx.media3.extractor.ExtractorInput;
import androidx.media3.extractor.ExtractorOutput;
import androidx.media3.extractor.ExtractorsFactory;
import androidx.media3.extractor.PositionHolder;
import androidx.media3.extractor.SeekMap;
import androidx.media3.extractor.TrackOutput;
import androidx.media3.extractor.text.SubtitleParser;
import androidx.media3.extractor.ts.TsExtractor;
import java.io.IOException;
import java.util.ArrayDeque;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * [FIELD_CODED_LIVE] Whole pictures for field-coded (1080i) channels.
 *
 * <p>Some broadcast channels send every picture as two separate H.264 field pictures, each behind
 * its own access unit delimiter. {@code FLAG_DETECT_ACCESS_UNITS}, which the player sets for
 * channels that carry no delimiters, tears those pictures up: the delimiter, each SEI and the
 * slice all become samples of their own. Measured on a real segment with the Media3 1.3.1 sources:
 * 2074 samples where the channel has 511 pictures, most of them holding no picture data. The
 * decoder never shows a frame and never reports an error, so the channel just sits there.
 *
 * <p>This wrapper sits between the stock extractor and the sample queue and glues the torn pieces
 * back together.
 *
 * <p>[WHOLE_PICTURES] (1.0.164) The same flag also cuts every channel that does carry delimiters:
 * the delimiter with its parameter sets becomes a sample with no picture in it, and the slices
 * follow as another. Some decoders stop on such empty input while the sound goes on. Pieces
 * without a slice are therefore joined to the picture that follows, on every H.264 channel. A
 * channel without delimiters has no such pieces and passes through call for call.
 *
 * <p>With {@code joinFields} the two fields of a picture also become one sample. That is only
 * asked for after a decoder stopped on a field-coded channel; others keep one field per sample.
 */
public final class FieldAwareHlsExtractorFactory implements HlsExtractorFactory {

  /** Called on the loading thread, once per track, when a field-coded channel is recognised. */
  public interface Listener {
    void onFieldCodedVideo();
  }

  private final HlsExtractorFactory delegate;
  private final boolean joinFields;
  @Nullable private final Listener listener;

  public FieldAwareHlsExtractorFactory(
      HlsExtractorFactory delegate, boolean joinFields, @Nullable Listener listener) {
    this.delegate = delegate;
    this.joinFields = joinFields;
    this.listener = listener;
  }

  /** The same repair for a channel that is one endless TS file instead of a playlist. */
  public static ExtractorsFactory wrap(
      ExtractorsFactory delegate, boolean joinFields, @Nullable Listener listener) {
    return new ExtractorsFactory() {
      @Override
      public Extractor[] createExtractors() {
        return repair(delegate.createExtractors());
      }

      @Override
      public Extractor[] createExtractors(Uri uri, Map<String, List<String>> responseHeaders) {
        return repair(delegate.createExtractors(uri, responseHeaders));
      }

      private Extractor[] repair(Extractor[] extractors) {
        for (int i = 0; i < extractors.length; i++) {
          if (extractors[i] instanceof TsExtractor) {
            extractors[i] = new TsFileExtractor(extractors[i], joinFields, listener);
          }
        }
        return extractors;
      }
    };
  }

  private static final class TsFileExtractor implements Extractor {
    private final Extractor delegate;
    private final boolean joinFields;
    @Nullable private final Listener listener;
    @Nullable private Output output;

    TsFileExtractor(Extractor delegate, boolean joinFields, @Nullable Listener listener) {
      this.delegate = delegate;
      this.joinFields = joinFields;
      this.listener = listener;
    }

    @Override
    public boolean sniff(ExtractorInput input) throws IOException {
      return delegate.sniff(input);
    }

    @Override
    public void init(ExtractorOutput extractorOutput) {
      output = new Output(extractorOutput, joinFields, listener);
      delegate.init(output);
    }

    @Override
    public int read(ExtractorInput input, PositionHolder seekPosition) throws IOException {
      return delegate.read(input, seekPosition);
    }

    @Override
    public void seek(long position, long timeUs) {
      if (output != null) {
        output.reset();
      }
      delegate.seek(position, timeUs);
    }

    @Override
    public void release() {
      delegate.release();
    }

    @Override
    public Extractor getUnderlyingImplementation() {
      return delegate.getUnderlyingImplementation();
    }
  }

  @Override
  public HlsMediaChunkExtractor createExtractor(
      Uri uri,
      Format format,
      @Nullable List<Format> muxedCaptionFormats,
      TimestampAdjuster timestampAdjuster,
      Map<String, List<String>> responseHeaders,
      ExtractorInput sniffingExtractorInput,
      PlayerId playerId)
      throws IOException {
    return new ChunkExtractor(
        delegate.createExtractor(
            uri,
            format,
            muxedCaptionFormats,
            timestampAdjuster,
            responseHeaders,
            sniffingExtractorInput,
            playerId),
        joinFields,
        listener);
  }

  // The caption settings belong to the wrapped factory; without these the interface defaults
  // would silently swallow them.

  @Override
  public HlsExtractorFactory setSubtitleParserFactory(
      SubtitleParser.Factory subtitleParserFactory) {
    delegate.setSubtitleParserFactory(subtitleParserFactory);
    return this;
  }

  @Override
  public HlsExtractorFactory experimentalParseSubtitlesDuringExtraction(
      boolean parseSubtitlesDuringExtraction) {
    delegate.experimentalParseSubtitlesDuringExtraction(parseSubtitlesDuringExtraction);
    return this;
  }

  @Override
  public Format getOutputTextFormat(Format sourceFormat) {
    return delegate.getOutputTextFormat(sourceFormat);
  }

  private static final class ChunkExtractor implements HlsMediaChunkExtractor {
    private final HlsMediaChunkExtractor delegate;
    private final boolean joinFields;
    @Nullable private final Listener listener;

    ChunkExtractor(
        HlsMediaChunkExtractor delegate, boolean joinFields, @Nullable Listener listener) {
      this.delegate = delegate;
      this.joinFields = joinFields;
      this.listener = listener;
    }

    @Override
    public void init(ExtractorOutput extractorOutput) {
      delegate.init(new Output(extractorOutput, joinFields, listener));
    }

    @Override
    public boolean read(ExtractorInput extractorInput) throws IOException {
      return delegate.read(extractorInput);
    }

    @Override
    public boolean isPackedAudioExtractor() {
      return delegate.isPackedAudioExtractor();
    }

    @Override
    public boolean isReusable() {
      return delegate.isReusable();
    }

    @Override
    public HlsMediaChunkExtractor recreate() {
      return new ChunkExtractor(delegate.recreate(), joinFields, listener);
    }

    @Override
    public void onTruncatedSegmentParsed() {
      delegate.onTruncatedSegmentParsed();
    }
  }

  /** Wraps the video track only; audio and metadata outputs are handed over untouched. */
  static final class Output implements ExtractorOutput {
    private final ExtractorOutput delegate;
    private final boolean joinFields;
    @Nullable private final Listener listener;
    private final Map<Integer, FieldTrackOutput> wrapped = new HashMap<>();

    Output(ExtractorOutput delegate, boolean joinFields, @Nullable Listener listener) {
      this.delegate = delegate;
      this.joinFields = joinFields;
      this.listener = listener;
    }

    void reset() {
      for (FieldTrackOutput track : wrapped.values()) {
        track.reset();
      }
    }

    @Override
    public TrackOutput track(int id, int type) {
      TrackOutput output = delegate.track(id, type);
      if (type != androidx.media3.common.C.TRACK_TYPE_VIDEO) {
        return output;
      }
      FieldTrackOutput track = wrapped.get(id);
      if (track == null) {
        track = new FieldTrackOutput(output, joinFields, listener);
        wrapped.put(id, track);
      }
      return track;
    }

    @Override
    public void endTracks() {
      delegate.endTracks();
    }

    @Override
    public void seekMap(SeekMap seekMap) {
      delegate.seekMap(seekMap);
    }
  }

  /** The first slice of a picture: where it starts and, for a field, which half it is. */
  private static final class Slice {
    final long start;
    boolean field;
    boolean bottom;
    int frameNum;

    Slice(long start) {
      this.start = start;
    }
  }

  static final class FieldTrackOutput implements TrackOutput {

    /** Slice header bytes needed to reach the field flags, with room for emulation prevention. */
    private static final int HEADER_BYTES = 24;

    private final TrackOutput delegate;
    private final boolean joinFields;
    @Nullable private final Listener listener;

    /** False once the stream is known not to be H.264; nothing is inspected from then on. */
    private boolean inspecting = true;

    private boolean fieldCoded;
    @Nullable private NalUnitUtil.SpsData sps;

    // Bytes handed to the delegate so far, and the start code scanner running over them.
    private long total;
    private int zeros;
    private boolean typeNext;
    private int headerLength = -1;

    /** Length of a slice header that arrived in the same packet as its SPS, before format(). */
    private int earlySliceLength;

    private final byte[] header = new byte[HEADER_BYTES];

    /** Slices whose sample has not been reported yet. */
    private final ArrayDeque<Slice> slices = new ArrayDeque<>();

    // Leading pieces of a picture (delimiter, SPS, PPS, SEI) waiting for its slice data.
    private boolean pending;
    private long pendingStart;
    private long pendingEnd;
    private int pendingFlags;

    // [joinFields] The first half of a picture, waiting for the second.
    @Nullable private Slice half;
    private long halfStart;
    private long halfEnd;
    private long halfTimeUs;
    private int halfFlags;

    FieldTrackOutput(TrackOutput delegate, boolean joinFields, @Nullable Listener listener) {
      this.delegate = delegate;
      this.joinFields = joinFields;
      this.listener = listener;
    }

    /** The input jumps to another place: forget everything half read. */
    void reset() {
      zeros = 0;
      typeNext = false;
      headerLength = -1;
      earlySliceLength = 0;
      slices.clear();
      pending = false;
      half = null;
    }

    @Override
    public void format(Format format) {
      if (inspecting) {
        sps = parseSps(format);
        if (sps == null) {
          stopInspecting();
        } else if (earlySliceLength > 0) {
          checkHeader(earlySliceLength);
          earlySliceLength = 0;
        }
      }
      delegate.format(format);
    }

    @Override
    public int sampleData(DataReader input, int length, boolean allowEndOfInput, int part)
        throws IOException {
      // The TS path never comes through here; without seeing the bytes there is nothing to decide.
      stopInspecting();
      return delegate.sampleData(input, length, allowEndOfInput, part);
    }

    @Override
    public void sampleData(ParsableByteArray data, int length, int part) {
      if (inspecting) {
        scan(data.getData(), data.getPosition(), length);
      }
      total += length;
      delegate.sampleData(data, length, part);
    }

    @Override
    public void sampleMetadata(
        long timeUs, int flags, int size, int offset, @Nullable CryptoData cryptoData) {
      if (!inspecting || cryptoData != null) {
        delegate.sampleMetadata(timeUs, flags, size, offset, cryptoData);
        return;
      }
      long end = total - offset;
      long start = end - size;
      if (pending && pendingEnd != start) {
        pending = false; // no picture ever came for it
      }
      Slice slice = takeSlicesBefore(end);
      if (slice == null) {
        if (!pending) {
          pending = true;
          pendingStart = start;
          pendingFlags = 0;
        }
        pendingEnd = end;
        pendingFlags |= flags;
        return;
      }
      if (pending) {
        start = pendingStart;
        flags |= pendingFlags;
        pending = false;
      }
      if (joinFields) {
        if (half != null
            && halfEnd == start
            && slice.field
            && slice.bottom != half.bottom
            && slice.frameNum == half.frameNum) {
          start = halfStart;
          timeUs = halfTimeUs;
          flags |= halfFlags;
          half = null;
        } else {
          sendHalf();
          if (slice.field) {
            half = slice;
            halfStart = start;
            halfEnd = end;
            halfTimeUs = timeUs;
            halfFlags = flags;
            return;
          }
        }
      }
      send(timeUs, flags, start, end);
    }

    private void send(long timeUs, int flags, long start, long end) {
      delegate.sampleMetadata(
          timeUs, flags, (int) (end - start), (int) (total - end), /* cryptoData= */ null);
    }

    private void sendHalf() {
      if (half != null) {
        half = null;
        send(halfTimeUs, halfFlags, halfStart, halfEnd);
      }
    }

    /** Drops the slices that start before {@code end}; returns the first one, if any. */
    @Nullable
    private Slice takeSlicesBefore(long end) {
      Slice first = null;
      while (!slices.isEmpty() && slices.peekFirst().start < end) {
        Slice slice = slices.removeFirst();
        if (first == null) {
          first = slice;
        }
      }
      return first;
    }

    private void stopInspecting() {
      sendHalf();
      pending = false;
      inspecting = false;
      fieldCoded = false;
      slices.clear();
    }

    // Finds NAL units across call boundaries and collects the head of every slice.
    private void scan(byte[] bytes, int from, int length) {
      for (int i = 0; i < length; i++) {
        int b = bytes[from + i] & 0xFF;
        if (typeNext) {
          typeNext = false;
          int type = b & 0x1F;
          if (type == 1 || type == 5) {
            slices.addLast(new Slice(total + i - 3)); // where its 00 00 01 begins
            headerLength = 0;
          }
        } else if (headerLength >= 0) {
          header[headerLength++] = (byte) b;
          if (headerLength == HEADER_BYTES) {
            checkSlice();
          }
        }
        if (b == 0) {
          zeros++;
        } else {
          if (b == 1 && zeros >= 2) {
            if (headerLength >= 0) {
              checkSlice(); // a slice shorter than the header window
            }
            typeNext = true;
          }
          zeros = 0;
        }
      }
    }

    private void checkSlice() {
      int length = headerLength;
      headerLength = -1;
      if (sps == null) {
        earlySliceLength = length;
      } else {
        checkHeader(length);
      }
    }

    private void checkHeader(int length) {
      Slice slice = slices.peekLast();
      if (sps == null || slice == null || (fieldCoded && !joinFields)) {
        return;
      }
      if (!readField(header, length, sps, slice) || fieldCoded) {
        return;
      }
      fieldCoded = true;
      if (listener != null) {
        listener.onFieldCodedVideo();
      }
    }

    @Nullable
    private static NalUnitUtil.SpsData parseSps(Format format) {
      if (!MimeTypes.VIDEO_H264.equals(format.sampleMimeType)
          || format.initializationData.isEmpty()) {
        return null;
      }
      byte[] nal = format.initializationData.get(0);
      int start = 0;
      while (start < nal.length && nal[start] == 0) {
        start++;
      }
      start++; // past the 01 of the start code
      if (start + 4 > nal.length || (nal[start] & 0x1F) != 7) {
        return null;
      }
      try {
        return NalUnitUtil.parseSpsNalUnit(nal, start, nal.length);
      } catch (RuntimeException e) {
        return null;
      }
    }
  }

  /** Reads field_pic_flag and what follows it from a slice header (ITU-T H.264, 7.3.3). */
  private static boolean readField(
      byte[] header, int length, NalUnitUtil.SpsData sps, Slice slice) {
    if (sps.frameMbsOnlyFlag) {
      return false;
    }
    BitReader bits = new BitReader(header, length);
    bits.readUe(); // first_mb_in_slice
    bits.readUe(); // slice_type
    bits.readUe(); // pic_parameter_set_id
    if (sps.separateColorPlaneFlag) {
      bits.read(2);
    }
    int frameNum = bits.read(sps.frameNumLength);
    boolean field = bits.read(1) == 1;
    boolean bottom = field && bits.read(1) == 1;
    if (!field || bits.overrun) {
      return false;
    }
    slice.field = true;
    slice.bottom = bottom;
    slice.frameNum = frameNum;
    return true;
  }

  /** Bit reader that skips emulation prevention bytes and never throws on short input. */
  private static final class BitReader {
    private final byte[] data;
    private final int limit;
    private int length;
    private int position;
    boolean overrun;

    BitReader(byte[] source, int sourceLength) {
      data = new byte[sourceLength];
      int zeros = 0;
      for (int i = 0; i < sourceLength; i++) {
        if (zeros >= 2 && source[i] == 3) {
          zeros = 0;
          continue;
        }
        zeros = source[i] == 0 ? zeros + 1 : 0;
        data[length++] = source[i];
      }
      limit = length * 8;
    }

    int read(int count) {
      int value = 0;
      for (int i = 0; i < count; i++) {
        value <<= 1;
        if (position >= limit) {
          overrun = true;
        } else {
          value |= (data[position >> 3] >> (7 - (position & 7))) & 1;
          position++;
        }
      }
      return value;
    }

    int readUe() {
      int leading = 0;
      while (read(1) == 0 && !overrun && leading < 31) {
        leading++;
      }
      return (1 << leading) - 1 + read(leading);
    }
  }
}
