// Canvas owns the pixels. Blood owns each GL context, shader and framebuffer.
(function (host, window) {
"use strict";
const types = ["WebGLObject","WebGLBuffer","WebGLShader","WebGLProgram","WebGLUniformLocation","WebGLVertexArrayObject","WebGLTexture","WebGLFramebuffer","WebGLRenderbuffer"];
types[11]="WebGLActiveInfo";
types[12]="WebGLShaderPrecisionFormat";
types[13]="WebGLQuery";
types[14]="WebGLSampler";
types[15]="WebGLSync";
types[16]="WebGLTransformFeedback";
const build = host.lazy([...types.filter(Boolean),"WebGLRenderingContext","WebGL2RenderingContext"], () => {
  const ctx = host.field(), handles = host.field(), classes = {};
  for (const name of types.filter(Boolean)) {
    const C = { [name]:class { constructor() { throw new TypeError("Illegal constructor"); } } }[name];
    if (!["WebGLObject","WebGLUniformLocation","WebGLActiveInfo","WebGLShaderPrecisionFormat"].includes(name)) Object.setPrototypeOf(C.prototype,classes.WebGLObject.prototype);
    classes[name] = C;
    host.platform(C);
  }
// Copyright (c) 2026 The Khronos Group Inc.
//
// Permission is hereby granted, free of charge, to any person obtaining a
// copy of this software and/or associated documentation files (the
// "Materials"), to deal in the Materials without restriction, including
// without limitation the rights to use, copy, modify, merge, publish,
// distribute, sublicense, and/or sell copies of the Materials, and to
// permit persons to whom the Materials are furnished to do so, subject to
// the following conditions:
//
// The above copyright notice and this permission notice shall be included
// in all copies or substantial portions of the Materials.
//
// THE MATERIALS ARE PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
// EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
// MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.
// IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY
// CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT,
// TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE
// MATERIALS OR THE USE OR OTHER DEALINGS IN THE MATERIALS.
  const constants = [
    ["DEPTH_BUFFER_BIT", 256],
    ["STENCIL_BUFFER_BIT", 1024],
    ["COLOR_BUFFER_BIT", 16384],
    ["POINTS", 0],
    ["LINES", 1],
    ["LINE_LOOP", 2],
    ["LINE_STRIP", 3],
    ["TRIANGLES", 4],
    ["TRIANGLE_STRIP", 5],
    ["TRIANGLE_FAN", 6],
    ["ZERO", 0],
    ["ONE", 1],
    ["SRC_COLOR", 768],
    ["ONE_MINUS_SRC_COLOR", 769],
    ["SRC_ALPHA", 770],
    ["ONE_MINUS_SRC_ALPHA", 771],
    ["DST_ALPHA", 772],
    ["ONE_MINUS_DST_ALPHA", 773],
    ["DST_COLOR", 774],
    ["ONE_MINUS_DST_COLOR", 775],
    ["SRC_ALPHA_SATURATE", 776],
    ["FUNC_ADD", 32774],
    ["BLEND_EQUATION", 32777],
    ["BLEND_EQUATION_RGB", 32777],
    ["BLEND_EQUATION_ALPHA", 34877],
    ["FUNC_SUBTRACT", 32778],
    ["FUNC_REVERSE_SUBTRACT", 32779],
    ["BLEND_DST_RGB", 32968],
    ["BLEND_SRC_RGB", 32969],
    ["BLEND_DST_ALPHA", 32970],
    ["BLEND_SRC_ALPHA", 32971],
    ["CONSTANT_COLOR", 32769],
    ["ONE_MINUS_CONSTANT_COLOR", 32770],
    ["CONSTANT_ALPHA", 32771],
    ["ONE_MINUS_CONSTANT_ALPHA", 32772],
    ["BLEND_COLOR", 32773],
    ["ARRAY_BUFFER", 34962],
    ["ELEMENT_ARRAY_BUFFER", 34963],
    ["ARRAY_BUFFER_BINDING", 34964],
    ["ELEMENT_ARRAY_BUFFER_BINDING", 34965],
    ["STREAM_DRAW", 35040],
    ["STATIC_DRAW", 35044],
    ["DYNAMIC_DRAW", 35048],
    ["BUFFER_SIZE", 34660],
    ["BUFFER_USAGE", 34661],
    ["CURRENT_VERTEX_ATTRIB", 34342],
    ["FRONT", 1028],
    ["BACK", 1029],
    ["FRONT_AND_BACK", 1032],
    ["CULL_FACE", 2884],
    ["BLEND", 3042],
    ["DITHER", 3024],
    ["STENCIL_TEST", 2960],
    ["DEPTH_TEST", 2929],
    ["SCISSOR_TEST", 3089],
    ["POLYGON_OFFSET_FILL", 32823],
    ["SAMPLE_ALPHA_TO_COVERAGE", 32926],
    ["SAMPLE_COVERAGE", 32928],
    ["NO_ERROR", 0],
    ["INVALID_ENUM", 1280],
    ["INVALID_VALUE", 1281],
    ["INVALID_OPERATION", 1282],
    ["OUT_OF_MEMORY", 1285],
    ["CW", 2304],
    ["CCW", 2305],
    ["LINE_WIDTH", 2849],
    ["ALIASED_POINT_SIZE_RANGE", 33901],
    ["ALIASED_LINE_WIDTH_RANGE", 33902],
    ["CULL_FACE_MODE", 2885],
    ["FRONT_FACE", 2886],
    ["DEPTH_RANGE", 2928],
    ["DEPTH_WRITEMASK", 2930],
    ["DEPTH_CLEAR_VALUE", 2931],
    ["DEPTH_FUNC", 2932],
    ["STENCIL_CLEAR_VALUE", 2961],
    ["STENCIL_FUNC", 2962],
    ["STENCIL_FAIL", 2964],
    ["STENCIL_PASS_DEPTH_FAIL", 2965],
    ["STENCIL_PASS_DEPTH_PASS", 2966],
    ["STENCIL_REF", 2967],
    ["STENCIL_VALUE_MASK", 2963],
    ["STENCIL_WRITEMASK", 2968],
    ["STENCIL_BACK_FUNC", 34816],
    ["STENCIL_BACK_FAIL", 34817],
    ["STENCIL_BACK_PASS_DEPTH_FAIL", 34818],
    ["STENCIL_BACK_PASS_DEPTH_PASS", 34819],
    ["STENCIL_BACK_REF", 36003],
    ["STENCIL_BACK_VALUE_MASK", 36004],
    ["STENCIL_BACK_WRITEMASK", 36005],
    ["VIEWPORT", 2978],
    ["SCISSOR_BOX", 3088],
    ["COLOR_CLEAR_VALUE", 3106],
    ["COLOR_WRITEMASK", 3107],
    ["UNPACK_ALIGNMENT", 3317],
    ["PACK_ALIGNMENT", 3333],
    ["MAX_TEXTURE_SIZE", 3379],
    ["MAX_VIEWPORT_DIMS", 3386],
    ["SUBPIXEL_BITS", 3408],
    ["RED_BITS", 3410],
    ["GREEN_BITS", 3411],
    ["BLUE_BITS", 3412],
    ["ALPHA_BITS", 3413],
    ["DEPTH_BITS", 3414],
    ["STENCIL_BITS", 3415],
    ["POLYGON_OFFSET_UNITS", 10752],
    ["POLYGON_OFFSET_FACTOR", 32824],
    ["TEXTURE_BINDING_2D", 32873],
    ["SAMPLE_BUFFERS", 32936],
    ["SAMPLES", 32937],
    ["SAMPLE_COVERAGE_VALUE", 32938],
    ["SAMPLE_COVERAGE_INVERT", 32939],
    ["COMPRESSED_TEXTURE_FORMATS", 34467],
    ["DONT_CARE", 4352],
    ["FASTEST", 4353],
    ["NICEST", 4354],
    ["GENERATE_MIPMAP_HINT", 33170],
    ["BYTE", 5120],
    ["UNSIGNED_BYTE", 5121],
    ["SHORT", 5122],
    ["UNSIGNED_SHORT", 5123],
    ["INT", 5124],
    ["UNSIGNED_INT", 5125],
    ["FLOAT", 5126],
    ["DEPTH_COMPONENT", 6402],
    ["ALPHA", 6406],
    ["RGB", 6407],
    ["RGBA", 6408],
    ["LUMINANCE", 6409],
    ["LUMINANCE_ALPHA", 6410],
    ["UNSIGNED_SHORT_4_4_4_4", 32819],
    ["UNSIGNED_SHORT_5_5_5_1", 32820],
    ["UNSIGNED_SHORT_5_6_5", 33635],
    ["FRAGMENT_SHADER", 35632],
    ["VERTEX_SHADER", 35633],
    ["MAX_VERTEX_ATTRIBS", 34921],
    ["MAX_VERTEX_UNIFORM_VECTORS", 36347],
    ["MAX_VARYING_VECTORS", 36348],
    ["MAX_COMBINED_TEXTURE_IMAGE_UNITS", 35661],
    ["MAX_VERTEX_TEXTURE_IMAGE_UNITS", 35660],
    ["MAX_TEXTURE_IMAGE_UNITS", 34930],
    ["MAX_FRAGMENT_UNIFORM_VECTORS", 36349],
    ["SHADER_TYPE", 35663],
    ["DELETE_STATUS", 35712],
    ["LINK_STATUS", 35714],
    ["VALIDATE_STATUS", 35715],
    ["ATTACHED_SHADERS", 35717],
    ["ACTIVE_UNIFORMS", 35718],
    ["ACTIVE_ATTRIBUTES", 35721],
    ["SHADING_LANGUAGE_VERSION", 35724],
    ["CURRENT_PROGRAM", 35725],
    ["NEVER", 512],
    ["LESS", 513],
    ["EQUAL", 514],
    ["LEQUAL", 515],
    ["GREATER", 516],
    ["NOTEQUAL", 517],
    ["GEQUAL", 518],
    ["ALWAYS", 519],
    ["KEEP", 7680],
    ["REPLACE", 7681],
    ["INCR", 7682],
    ["DECR", 7683],
    ["INVERT", 5386],
    ["INCR_WRAP", 34055],
    ["DECR_WRAP", 34056],
    ["VENDOR", 7936],
    ["RENDERER", 7937],
    ["VERSION", 7938],
    ["NEAREST", 9728],
    ["LINEAR", 9729],
    ["NEAREST_MIPMAP_NEAREST", 9984],
    ["LINEAR_MIPMAP_NEAREST", 9985],
    ["NEAREST_MIPMAP_LINEAR", 9986],
    ["LINEAR_MIPMAP_LINEAR", 9987],
    ["TEXTURE_MAG_FILTER", 10240],
    ["TEXTURE_MIN_FILTER", 10241],
    ["TEXTURE_WRAP_S", 10242],
    ["TEXTURE_WRAP_T", 10243],
    ["TEXTURE_2D", 3553],
    ["TEXTURE", 5890],
    ["TEXTURE_CUBE_MAP", 34067],
    ["TEXTURE_BINDING_CUBE_MAP", 34068],
    ["TEXTURE_CUBE_MAP_POSITIVE_X", 34069],
    ["TEXTURE_CUBE_MAP_NEGATIVE_X", 34070],
    ["TEXTURE_CUBE_MAP_POSITIVE_Y", 34071],
    ["TEXTURE_CUBE_MAP_NEGATIVE_Y", 34072],
    ["TEXTURE_CUBE_MAP_POSITIVE_Z", 34073],
    ["TEXTURE_CUBE_MAP_NEGATIVE_Z", 34074],
    ["MAX_CUBE_MAP_TEXTURE_SIZE", 34076],
    ["TEXTURE0", 33984],
    ["TEXTURE1", 33985],
    ["TEXTURE2", 33986],
    ["TEXTURE3", 33987],
    ["TEXTURE4", 33988],
    ["TEXTURE5", 33989],
    ["TEXTURE6", 33990],
    ["TEXTURE7", 33991],
    ["TEXTURE8", 33992],
    ["TEXTURE9", 33993],
    ["TEXTURE10", 33994],
    ["TEXTURE11", 33995],
    ["TEXTURE12", 33996],
    ["TEXTURE13", 33997],
    ["TEXTURE14", 33998],
    ["TEXTURE15", 33999],
    ["TEXTURE16", 34000],
    ["TEXTURE17", 34001],
    ["TEXTURE18", 34002],
    ["TEXTURE19", 34003],
    ["TEXTURE20", 34004],
    ["TEXTURE21", 34005],
    ["TEXTURE22", 34006],
    ["TEXTURE23", 34007],
    ["TEXTURE24", 34008],
    ["TEXTURE25", 34009],
    ["TEXTURE26", 34010],
    ["TEXTURE27", 34011],
    ["TEXTURE28", 34012],
    ["TEXTURE29", 34013],
    ["TEXTURE30", 34014],
    ["TEXTURE31", 34015],
    ["ACTIVE_TEXTURE", 34016],
    ["REPEAT", 10497],
    ["CLAMP_TO_EDGE", 33071],
    ["MIRRORED_REPEAT", 33648],
    ["FLOAT_VEC2", 35664],
    ["FLOAT_VEC3", 35665],
    ["FLOAT_VEC4", 35666],
    ["INT_VEC2", 35667],
    ["INT_VEC3", 35668],
    ["INT_VEC4", 35669],
    ["BOOL", 35670],
    ["BOOL_VEC2", 35671],
    ["BOOL_VEC3", 35672],
    ["BOOL_VEC4", 35673],
    ["FLOAT_MAT2", 35674],
    ["FLOAT_MAT3", 35675],
    ["FLOAT_MAT4", 35676],
    ["SAMPLER_2D", 35678],
    ["SAMPLER_CUBE", 35680],
    ["VERTEX_ATTRIB_ARRAY_ENABLED", 34338],
    ["VERTEX_ATTRIB_ARRAY_SIZE", 34339],
    ["VERTEX_ATTRIB_ARRAY_STRIDE", 34340],
    ["VERTEX_ATTRIB_ARRAY_TYPE", 34341],
    ["VERTEX_ATTRIB_ARRAY_NORMALIZED", 34922],
    ["VERTEX_ATTRIB_ARRAY_POINTER", 34373],
    ["VERTEX_ATTRIB_ARRAY_BUFFER_BINDING", 34975],
    ["IMPLEMENTATION_COLOR_READ_TYPE", 35738],
    ["IMPLEMENTATION_COLOR_READ_FORMAT", 35739],
    ["COMPILE_STATUS", 35713],
    ["LOW_FLOAT", 36336],
    ["MEDIUM_FLOAT", 36337],
    ["HIGH_FLOAT", 36338],
    ["LOW_INT", 36339],
    ["MEDIUM_INT", 36340],
    ["HIGH_INT", 36341],
    ["FRAMEBUFFER", 36160],
    ["RENDERBUFFER", 36161],
    ["RGBA4", 32854],
    ["RGB5_A1", 32855],
    ["RGBA8", 32856],
    ["RGB565", 36194],
    ["DEPTH_COMPONENT16", 33189],
    ["STENCIL_INDEX8", 36168],
    ["DEPTH_STENCIL", 34041],
    ["RENDERBUFFER_WIDTH", 36162],
    ["RENDERBUFFER_HEIGHT", 36163],
    ["RENDERBUFFER_INTERNAL_FORMAT", 36164],
    ["RENDERBUFFER_RED_SIZE", 36176],
    ["RENDERBUFFER_GREEN_SIZE", 36177],
    ["RENDERBUFFER_BLUE_SIZE", 36178],
    ["RENDERBUFFER_ALPHA_SIZE", 36179],
    ["RENDERBUFFER_DEPTH_SIZE", 36180],
    ["RENDERBUFFER_STENCIL_SIZE", 36181],
    ["FRAMEBUFFER_ATTACHMENT_OBJECT_TYPE", 36048],
    ["FRAMEBUFFER_ATTACHMENT_OBJECT_NAME", 36049],
    ["FRAMEBUFFER_ATTACHMENT_TEXTURE_LEVEL", 36050],
    ["FRAMEBUFFER_ATTACHMENT_TEXTURE_CUBE_MAP_FACE", 36051],
    ["COLOR_ATTACHMENT0", 36064],
    ["DEPTH_ATTACHMENT", 36096],
    ["STENCIL_ATTACHMENT", 36128],
    ["DEPTH_STENCIL_ATTACHMENT", 33306],
    ["NONE", 0],
    ["FRAMEBUFFER_COMPLETE", 36053],
    ["FRAMEBUFFER_INCOMPLETE_ATTACHMENT", 36054],
    ["FRAMEBUFFER_INCOMPLETE_MISSING_ATTACHMENT", 36055],
    ["FRAMEBUFFER_INCOMPLETE_DIMENSIONS", 36057],
    ["FRAMEBUFFER_UNSUPPORTED", 36061],
    ["FRAMEBUFFER_BINDING", 36006],
    ["RENDERBUFFER_BINDING", 36007],
    ["MAX_RENDERBUFFER_SIZE", 34024],
    ["INVALID_FRAMEBUFFER_OPERATION", 1286],
    ["UNPACK_FLIP_Y_WEBGL", 37440],
    ["UNPACK_PREMULTIPLY_ALPHA_WEBGL", 37441],
    ["CONTEXT_LOST_WEBGL", 37442],
    ["UNPACK_COLORSPACE_CONVERSION_WEBGL", 37443],
    ["BROWSER_DEFAULT_WEBGL", 37444],
    ["READ_BUFFER", 3074],
    ["UNPACK_ROW_LENGTH", 3314],
    ["UNPACK_SKIP_ROWS", 3315],
    ["UNPACK_SKIP_PIXELS", 3316],
    ["PACK_ROW_LENGTH", 3330],
    ["PACK_SKIP_ROWS", 3331],
    ["PACK_SKIP_PIXELS", 3332],
    ["COLOR", 6144],
    ["DEPTH", 6145],
    ["STENCIL", 6146],
    ["RED", 6403],
    ["RGB8", 32849],
    ["RGB10_A2", 32857],
    ["TEXTURE_BINDING_3D", 32874],
    ["UNPACK_SKIP_IMAGES", 32877],
    ["UNPACK_IMAGE_HEIGHT", 32878],
    ["TEXTURE_3D", 32879],
    ["TEXTURE_WRAP_R", 32882],
    ["MAX_3D_TEXTURE_SIZE", 32883],
    ["UNSIGNED_INT_2_10_10_10_REV", 33640],
    ["MAX_ELEMENTS_VERTICES", 33000],
    ["MAX_ELEMENTS_INDICES", 33001],
    ["TEXTURE_MIN_LOD", 33082],
    ["TEXTURE_MAX_LOD", 33083],
    ["TEXTURE_BASE_LEVEL", 33084],
    ["TEXTURE_MAX_LEVEL", 33085],
    ["MIN", 32775],
    ["MAX", 32776],
    ["DEPTH_COMPONENT24", 33190],
    ["MAX_TEXTURE_LOD_BIAS", 34045],
    ["TEXTURE_COMPARE_MODE", 34892],
    ["TEXTURE_COMPARE_FUNC", 34893],
    ["CURRENT_QUERY", 34917],
    ["QUERY_RESULT", 34918],
    ["QUERY_RESULT_AVAILABLE", 34919],
    ["STREAM_READ", 35041],
    ["STREAM_COPY", 35042],
    ["STATIC_READ", 35045],
    ["STATIC_COPY", 35046],
    ["DYNAMIC_READ", 35049],
    ["DYNAMIC_COPY", 35050],
    ["MAX_DRAW_BUFFERS", 34852],
    ["DRAW_BUFFER0", 34853],
    ["DRAW_BUFFER1", 34854],
    ["DRAW_BUFFER2", 34855],
    ["DRAW_BUFFER3", 34856],
    ["DRAW_BUFFER4", 34857],
    ["DRAW_BUFFER5", 34858],
    ["DRAW_BUFFER6", 34859],
    ["DRAW_BUFFER7", 34860],
    ["DRAW_BUFFER8", 34861],
    ["DRAW_BUFFER9", 34862],
    ["DRAW_BUFFER10", 34863],
    ["DRAW_BUFFER11", 34864],
    ["DRAW_BUFFER12", 34865],
    ["DRAW_BUFFER13", 34866],
    ["DRAW_BUFFER14", 34867],
    ["DRAW_BUFFER15", 34868],
    ["MAX_FRAGMENT_UNIFORM_COMPONENTS", 35657],
    ["MAX_VERTEX_UNIFORM_COMPONENTS", 35658],
    ["SAMPLER_3D", 35679],
    ["SAMPLER_2D_SHADOW", 35682],
    ["FRAGMENT_SHADER_DERIVATIVE_HINT", 35723],
    ["PIXEL_PACK_BUFFER", 35051],
    ["PIXEL_UNPACK_BUFFER", 35052],
    ["PIXEL_PACK_BUFFER_BINDING", 35053],
    ["PIXEL_UNPACK_BUFFER_BINDING", 35055],
    ["FLOAT_MAT2x3", 35685],
    ["FLOAT_MAT2x4", 35686],
    ["FLOAT_MAT3x2", 35687],
    ["FLOAT_MAT3x4", 35688],
    ["FLOAT_MAT4x2", 35689],
    ["FLOAT_MAT4x3", 35690],
    ["SRGB", 35904],
    ["SRGB8", 35905],
    ["SRGB8_ALPHA8", 35907],
    ["COMPARE_REF_TO_TEXTURE", 34894],
    ["RGBA32F", 34836],
    ["RGB32F", 34837],
    ["RGBA16F", 34842],
    ["RGB16F", 34843],
    ["VERTEX_ATTRIB_ARRAY_INTEGER", 35069],
    ["MAX_ARRAY_TEXTURE_LAYERS", 35071],
    ["MIN_PROGRAM_TEXEL_OFFSET", 35076],
    ["MAX_PROGRAM_TEXEL_OFFSET", 35077],
    ["MAX_VARYING_COMPONENTS", 35659],
    ["TEXTURE_2D_ARRAY", 35866],
    ["TEXTURE_BINDING_2D_ARRAY", 35869],
    ["R11F_G11F_B10F", 35898],
    ["UNSIGNED_INT_10F_11F_11F_REV", 35899],
    ["RGB9_E5", 35901],
    ["UNSIGNED_INT_5_9_9_9_REV", 35902],
    ["TRANSFORM_FEEDBACK_BUFFER_MODE", 35967],
    ["MAX_TRANSFORM_FEEDBACK_SEPARATE_COMPONENTS", 35968],
    ["TRANSFORM_FEEDBACK_VARYINGS", 35971],
    ["TRANSFORM_FEEDBACK_BUFFER_START", 35972],
    ["TRANSFORM_FEEDBACK_BUFFER_SIZE", 35973],
    ["TRANSFORM_FEEDBACK_PRIMITIVES_WRITTEN", 35976],
    ["RASTERIZER_DISCARD", 35977],
    ["MAX_TRANSFORM_FEEDBACK_INTERLEAVED_COMPONENTS", 35978],
    ["MAX_TRANSFORM_FEEDBACK_SEPARATE_ATTRIBS", 35979],
    ["INTERLEAVED_ATTRIBS", 35980],
    ["SEPARATE_ATTRIBS", 35981],
    ["TRANSFORM_FEEDBACK_BUFFER", 35982],
    ["TRANSFORM_FEEDBACK_BUFFER_BINDING", 35983],
    ["RGBA32UI", 36208],
    ["RGB32UI", 36209],
    ["RGBA16UI", 36214],
    ["RGB16UI", 36215],
    ["RGBA8UI", 36220],
    ["RGB8UI", 36221],
    ["RGBA32I", 36226],
    ["RGB32I", 36227],
    ["RGBA16I", 36232],
    ["RGB16I", 36233],
    ["RGBA8I", 36238],
    ["RGB8I", 36239],
    ["RED_INTEGER", 36244],
    ["RGB_INTEGER", 36248],
    ["RGBA_INTEGER", 36249],
    ["SAMPLER_2D_ARRAY", 36289],
    ["SAMPLER_2D_ARRAY_SHADOW", 36292],
    ["SAMPLER_CUBE_SHADOW", 36293],
    ["UNSIGNED_INT_VEC2", 36294],
    ["UNSIGNED_INT_VEC3", 36295],
    ["UNSIGNED_INT_VEC4", 36296],
    ["INT_SAMPLER_2D", 36298],
    ["INT_SAMPLER_3D", 36299],
    ["INT_SAMPLER_CUBE", 36300],
    ["INT_SAMPLER_2D_ARRAY", 36303],
    ["UNSIGNED_INT_SAMPLER_2D", 36306],
    ["UNSIGNED_INT_SAMPLER_3D", 36307],
    ["UNSIGNED_INT_SAMPLER_CUBE", 36308],
    ["UNSIGNED_INT_SAMPLER_2D_ARRAY", 36311],
    ["DEPTH_COMPONENT32F", 36012],
    ["DEPTH32F_STENCIL8", 36013],
    ["FLOAT_32_UNSIGNED_INT_24_8_REV", 36269],
    ["FRAMEBUFFER_ATTACHMENT_COLOR_ENCODING", 33296],
    ["FRAMEBUFFER_ATTACHMENT_COMPONENT_TYPE", 33297],
    ["FRAMEBUFFER_ATTACHMENT_RED_SIZE", 33298],
    ["FRAMEBUFFER_ATTACHMENT_GREEN_SIZE", 33299],
    ["FRAMEBUFFER_ATTACHMENT_BLUE_SIZE", 33300],
    ["FRAMEBUFFER_ATTACHMENT_ALPHA_SIZE", 33301],
    ["FRAMEBUFFER_ATTACHMENT_DEPTH_SIZE", 33302],
    ["FRAMEBUFFER_ATTACHMENT_STENCIL_SIZE", 33303],
    ["FRAMEBUFFER_DEFAULT", 33304],
    ["UNSIGNED_INT_24_8", 34042],
    ["DEPTH24_STENCIL8", 35056],
    ["UNSIGNED_NORMALIZED", 35863],
    ["DRAW_FRAMEBUFFER_BINDING", 36006],
    ["READ_FRAMEBUFFER", 36008],
    ["DRAW_FRAMEBUFFER", 36009],
    ["READ_FRAMEBUFFER_BINDING", 36010],
    ["RENDERBUFFER_SAMPLES", 36011],
    ["FRAMEBUFFER_ATTACHMENT_TEXTURE_LAYER", 36052],
    ["MAX_COLOR_ATTACHMENTS", 36063],
    ["COLOR_ATTACHMENT1", 36065],
    ["COLOR_ATTACHMENT2", 36066],
    ["COLOR_ATTACHMENT3", 36067],
    ["COLOR_ATTACHMENT4", 36068],
    ["COLOR_ATTACHMENT5", 36069],
    ["COLOR_ATTACHMENT6", 36070],
    ["COLOR_ATTACHMENT7", 36071],
    ["COLOR_ATTACHMENT8", 36072],
    ["COLOR_ATTACHMENT9", 36073],
    ["COLOR_ATTACHMENT10", 36074],
    ["COLOR_ATTACHMENT11", 36075],
    ["COLOR_ATTACHMENT12", 36076],
    ["COLOR_ATTACHMENT13", 36077],
    ["COLOR_ATTACHMENT14", 36078],
    ["COLOR_ATTACHMENT15", 36079],
    ["FRAMEBUFFER_INCOMPLETE_MULTISAMPLE", 36182],
    ["MAX_SAMPLES", 36183],
    ["HALF_FLOAT", 5131],
    ["RG", 33319],
    ["RG_INTEGER", 33320],
    ["R8", 33321],
    ["RG8", 33323],
    ["R16F", 33325],
    ["R32F", 33326],
    ["RG16F", 33327],
    ["RG32F", 33328],
    ["R8I", 33329],
    ["R8UI", 33330],
    ["R16I", 33331],
    ["R16UI", 33332],
    ["R32I", 33333],
    ["R32UI", 33334],
    ["RG8I", 33335],
    ["RG8UI", 33336],
    ["RG16I", 33337],
    ["RG16UI", 33338],
    ["RG32I", 33339],
    ["RG32UI", 33340],
    ["VERTEX_ARRAY_BINDING", 34229],
    ["R8_SNORM", 36756],
    ["RG8_SNORM", 36757],
    ["RGB8_SNORM", 36758],
    ["RGBA8_SNORM", 36759],
    ["SIGNED_NORMALIZED", 36764],
    ["COPY_READ_BUFFER", 36662],
    ["COPY_WRITE_BUFFER", 36663],
    ["COPY_READ_BUFFER_BINDING", 36662],
    ["COPY_WRITE_BUFFER_BINDING", 36663],
    ["UNIFORM_BUFFER", 35345],
    ["UNIFORM_BUFFER_BINDING", 35368],
    ["UNIFORM_BUFFER_START", 35369],
    ["UNIFORM_BUFFER_SIZE", 35370],
    ["MAX_VERTEX_UNIFORM_BLOCKS", 35371],
    ["MAX_FRAGMENT_UNIFORM_BLOCKS", 35373],
    ["MAX_COMBINED_UNIFORM_BLOCKS", 35374],
    ["MAX_UNIFORM_BUFFER_BINDINGS", 35375],
    ["MAX_UNIFORM_BLOCK_SIZE", 35376],
    ["MAX_COMBINED_VERTEX_UNIFORM_COMPONENTS", 35377],
    ["MAX_COMBINED_FRAGMENT_UNIFORM_COMPONENTS", 35379],
    ["UNIFORM_BUFFER_OFFSET_ALIGNMENT", 35380],
    ["ACTIVE_UNIFORM_BLOCKS", 35382],
    ["UNIFORM_TYPE", 35383],
    ["UNIFORM_SIZE", 35384],
    ["UNIFORM_BLOCK_INDEX", 35386],
    ["UNIFORM_OFFSET", 35387],
    ["UNIFORM_ARRAY_STRIDE", 35388],
    ["UNIFORM_MATRIX_STRIDE", 35389],
    ["UNIFORM_IS_ROW_MAJOR", 35390],
    ["UNIFORM_BLOCK_BINDING", 35391],
    ["UNIFORM_BLOCK_DATA_SIZE", 35392],
    ["UNIFORM_BLOCK_ACTIVE_UNIFORMS", 35394],
    ["UNIFORM_BLOCK_ACTIVE_UNIFORM_INDICES", 35395],
    ["UNIFORM_BLOCK_REFERENCED_BY_VERTEX_SHADER", 35396],
    ["UNIFORM_BLOCK_REFERENCED_BY_FRAGMENT_SHADER", 35398],
    ["INVALID_INDEX", 4294967295],
    ["MAX_VERTEX_OUTPUT_COMPONENTS", 37154],
    ["MAX_FRAGMENT_INPUT_COMPONENTS", 37157],
    ["MAX_SERVER_WAIT_TIMEOUT", 37137],
    ["OBJECT_TYPE", 37138],
    ["SYNC_CONDITION", 37139],
    ["SYNC_STATUS", 37140],
    ["SYNC_FLAGS", 37141],
    ["SYNC_FENCE", 37142],
    ["SYNC_GPU_COMMANDS_COMPLETE", 37143],
    ["UNSIGNALED", 37144],
    ["SIGNALED", 37145],
    ["ALREADY_SIGNALED", 37146],
    ["TIMEOUT_EXPIRED", 37147],
    ["CONDITION_SATISFIED", 37148],
    ["WAIT_FAILED", 37149],
    ["SYNC_FLUSH_COMMANDS_BIT", 1],
    ["VERTEX_ATTRIB_ARRAY_DIVISOR", 35070],
    ["ANY_SAMPLES_PASSED", 35887],
    ["ANY_SAMPLES_PASSED_CONSERVATIVE", 36202],
    ["SAMPLER_BINDING", 35097],
    ["RGB10_A2UI", 36975],
    ["INT_2_10_10_10_REV", 36255],
    ["TRANSFORM_FEEDBACK", 36386],
    ["TRANSFORM_FEEDBACK_PAUSED", 36387],
    ["TRANSFORM_FEEDBACK_ACTIVE", 36388],
    ["TRANSFORM_FEEDBACK_BINDING", 36389],
    ["TEXTURE_IMMUTABLE_FORMAT", 37167],
    ["MAX_ELEMENT_INDEX", 36203],
    ["TEXTURE_IMMUTABLE_LEVELS", 33503],
    ["MAX_CLIENT_WAIT_TIMEOUT_WEBGL", 37447]
  ];
  const methods = ["getContextAttributes", "isContextLost", "getSupportedExtensions", "getExtension", "drawingBufferStorage", "activeTexture", "attachShader", "bindAttribLocation", "bindBuffer", "bindFramebuffer", "bindRenderbuffer", "bindTexture", "blendColor", "blendEquation", "blendEquationSeparate", "blendFunc", "blendFuncSeparate", "checkFramebufferStatus", "clear", "clearColor", "clearDepth", "clearStencil", "colorMask", "compileShader", "copyTexImage2D", "copyTexSubImage2D", "createBuffer", "createFramebuffer", "createProgram", "createRenderbuffer", "createShader", "createTexture", "cullFace", "deleteBuffer", "deleteFramebuffer", "deleteProgram", "deleteRenderbuffer", "deleteShader", "deleteTexture", "depthFunc", "depthMask", "depthRange", "detachShader", "disable", "disableVertexAttribArray", "drawArrays", "drawElements", "enable", "enableVertexAttribArray", "finish", "flush", "framebufferRenderbuffer", "framebufferTexture2D", "frontFace", "generateMipmap", "getActiveAttrib", "getActiveUniform", "getAttachedShaders", "getAttribLocation", "getBufferParameter", "getParameter", "getError", "getFramebufferAttachmentParameter", "getProgramParameter", "getProgramInfoLog", "getRenderbufferParameter", "getShaderParameter", "getShaderPrecisionFormat", "getShaderInfoLog", "getShaderSource", "getTexParameter", "getUniform", "getUniformLocation", "getVertexAttrib", "getVertexAttribOffset", "hint", "isBuffer", "isEnabled", "isFramebuffer", "isProgram", "isRenderbuffer", "isShader", "isTexture", "lineWidth", "linkProgram", "pixelStorei", "polygonOffset", "renderbufferStorage", "sampleCoverage", "scissor", "shaderSource", "stencilFunc", "stencilFuncSeparate", "stencilMask", "stencilMaskSeparate", "stencilOp", "stencilOpSeparate", "texParameterf", "texParameteri", "uniform1f", "uniform2f", "uniform3f", "uniform4f", "uniform1i", "uniform2i", "uniform3i", "uniform4i", "useProgram", "validateProgram", "vertexAttrib1f", "vertexAttrib2f", "vertexAttrib3f", "vertexAttrib4f", "vertexAttrib1fv", "vertexAttrib2fv", "vertexAttrib3fv", "vertexAttrib4fv", "vertexAttribPointer", "viewport", "bufferData", "bufferSubData", "compressedTexImage2D", "compressedTexSubImage2D", "readPixels", "texImage2D", "texSubImage2D", "uniform1fv", "uniform2fv", "uniform3fv", "uniform4fv", "uniform1iv", "uniform2iv", "uniform3iv", "uniform4iv", "uniformMatrix2fv", "uniformMatrix3fv", "uniformMatrix4fv", "copyBufferSubData", "getBufferSubData", "blitFramebuffer", "framebufferTextureLayer", "invalidateFramebuffer", "invalidateSubFramebuffer", "readBuffer", "getInternalformatParameter", "renderbufferStorageMultisample", "texStorage2D", "texStorage3D", "texImage3D", "texSubImage3D", "copyTexSubImage3D", "compressedTexImage3D", "compressedTexSubImage3D", "getFragDataLocation", "uniform1ui", "uniform2ui", "uniform3ui", "uniform4ui", "uniform1uiv", "uniform2uiv", "uniform3uiv", "uniform4uiv", "uniformMatrix3x2fv", "uniformMatrix4x2fv", "uniformMatrix2x3fv", "uniformMatrix4x3fv", "uniformMatrix2x4fv", "uniformMatrix3x4fv", "vertexAttribI4i", "vertexAttribI4iv", "vertexAttribI4ui", "vertexAttribI4uiv", "vertexAttribIPointer", "vertexAttribDivisor", "drawArraysInstanced", "drawElementsInstanced", "drawRangeElements", "drawBuffers", "clearBufferfv", "clearBufferiv", "clearBufferuiv", "clearBufferfi", "createQuery", "deleteQuery", "isQuery", "beginQuery", "endQuery", "getQuery", "getQueryParameter", "createSampler", "deleteSampler", "isSampler", "bindSampler", "samplerParameteri", "samplerParameterf", "getSamplerParameter", "fenceSync", "isSync", "deleteSync", "clientWaitSync", "waitSync", "getSyncParameter", "createTransformFeedback", "deleteTransformFeedback", "isTransformFeedback", "bindTransformFeedback", "beginTransformFeedback", "endTransformFeedback", "transformFeedbackVaryings", "getTransformFeedbackVarying", "pauseTransformFeedback", "resumeTransformFeedback", "bindBufferBase", "bindBufferRange", "getIndexedParameter", "getUniformIndices", "getActiveUniforms", "getUniformBlockIndex", "getActiveUniformBlockParameter", "getActiveUniformBlockName", "uniformBlockBinding", "createVertexArray", "deleteVertexArray", "isVertexArray", "bindVertexArray"];
  // Match the float texture and framebuffer switches in Blood Browser.
  const common = ["WEBGL_debug_renderer_info","WEBGL_lose_context","OES_texture_float_linear","EXT_color_buffer_half_float"];
  const extensions = ["OES_element_index_uint","OES_standard_derivatives","OES_texture_float",
    "OES_texture_half_float","OES_texture_half_float_linear","WEBGL_color_buffer_float","WEBGL_depth_texture","EXT_blend_minmax"];
  const extValues = {
    OES_texture_half_float:{HALF_FLOAT_OES:36193},
    OES_standard_derivatives:{FRAGMENT_SHADER_DERIVATIVE_HINT_OES:35723},
    WEBGL_depth_texture:{UNSIGNED_INT_24_8_WEBGL:34042},
    EXT_blend_minmax:{MIN_EXT:32775,MAX_EXT:32776},
    WEBGL_color_buffer_float:{RGBA32F_EXT:34836,FRAMEBUFFER_ATTACHMENT_COMPONENT_TYPE_EXT:33297,UNSIGNED_NORMALIZED_EXT:35863},
    EXT_color_buffer_half_float:{RGBA16F_EXT:34842,RGB16F_EXT:34843,FRAMEBUFFER_ATTACHMENT_COMPONENT_TYPE_EXT:33297,UNSIGNED_NORMALIZED_EXT:35863}
  };
  const record=(kind,fields)=>{
    const v=host.create(classes[types[kind]].prototype);
    for(const [key,value] of Object.entries(fields)) Object.defineProperty(v,key,{enumerable:true,value});
    return v;
  };
  const expected = {
    bindBuffer:[,1],bindBufferBase:[,,1],bindBufferRange:[,,1],bindTexture:[,6],bindFramebuffer:[,7],
    bindRenderbuffer:[,8],framebufferTexture2D:[,,,6],framebufferTextureLayer:[,,6],framebufferRenderbuffer:[,,,8],
    attachShader:[3,2],detachShader:[3,2],getUniform:[3,4],useProgram:[3],bindVertexArray:[5],
    beginQuery:[,13],bindSampler:[,14],bindTransformFeedback:[,16],shaderSource:[2],compileShader:[2],
    getShaderInfoLog:[2],getShaderSource:[2],getShaderParameter:[2],clientWaitSync:[15],waitSync:[15],getSyncParameter:[15]
  };
  for(let i=1;i<types.length;i++) if(types[i]) expected["delete"+types[i].slice(5).replace(/VertexArrayObject$/,"VertexArray")]=[i];
  const extensionMethods = {
    ANGLE_instanced_arrays:["ANGLE",["drawArraysInstanced","drawElementsInstanced","vertexAttribDivisor"],"VERTEX_ATTRIB_ARRAY_DIVISOR_ANGLE",35070],
    OES_vertex_array_object:["OES",["createVertexArray","deleteVertexArray","isVertexArray","bindVertexArray"],"VERTEX_ARRAY_BINDING_OES",34229],
  };
  function span(v, offset, count) {
    const width=v.BYTES_PER_ELEMENT || 1;
    const off=(offset>>>0)*width, n=count===undefined || +count===0?v.byteLength-off:(count>>>0)*width;
    if (off>v.byteLength || n>v.byteLength-off || n>134217728) throw new RangeError("Invalid buffer range");
    return new Uint8Array(v.buffer||v,(v.byteOffset||0)+off,n);
  }
  function run(c,name,args) {
    if (!c.hold.surface) return name === "isContextLost" ? true : null;
    if (name === "isContextLost") return !!c.lost;
    if (c.lost && name!=="getError") {
      if (name.startsWith("is")) return false;
      if (name.startsWith("get") || name.startsWith("create")) return null;
      return;
    }
    if (name === "getContextAttributes") return {...c.options};

    if (name === "getSupportedExtensions") return c.supported.slice();
    if (name === "getExtension") {
      const request=String(args[0]).toLowerCase();
      const key=c.supported.find(k=>k.toLowerCase()===request);
      if (!key) return null;
      if (c.extensions.has(key)) return c.extensions.get(key);
      const ext={};
      c.extensions.set(key,ext);
      if (Object.hasOwn(extensionMethods,key)) {
        const [suffix,methods,constant,value]=extensionMethods[key];
        ext[constant]=value;
        for (const method of methods) ext[method+suffix]=(...a)=>run(c,method,a);
        return ext;
      }
      if (extValues[key]) Object.assign(ext,extValues[key]);
      if (key==="OES_texture_float_linear") run(c,"float_linear",[]);
      if (key.includes("color_buffer")) run(c,"float_color",[]);
      if (key==="WEBGL_lose_context") {
        ext.loseContext=()=>{
          if(c.lost) return;
          run(c,"loseContext",[]);
          c.lost=true;
          host.setTimer(()=>{
            const e=new window.Event("webglcontextlost",{cancelable:true});
            c.canvas.dispatchEvent(e);
            c.restorable=e.defaultPrevented;
          },0,false);
        };
        ext.restoreContext=()=>host.setTimer(()=>{
          if(!c.lost || !c.restorable || !host.glCall(c.hold.surface,"restore",c.init)) return;
          c.generation++;
          c.objects.clear();
          c.extensions.clear();
          c.lost=c.restorable=false;
          c.canvas.dispatchEvent(new window.Event("webglcontextrestored"));
        },0,false);
      }
      if (key === "OES_element_index_uint") run(c,"indices32",[]);
      if (key==="WEBGL_debug_renderer_info") Object.assign(ext,{UNMASKED_VENDOR_WEBGL:37445,UNMASKED_RENDERER_WEBGL:37446});
      return ext;
    }
    if (name === "getShaderPrecisionFormat") {
      const stage=args[0]>>>0, precision=args[1]>>>0;
      if ((stage!==35632 && stage!==35633) || precision<36336 || precision>36341) {
        run(c,"invalidEnum",[]);
        return null;
      }
      return record(12,precision<=36338 ? {rangeMin:127,rangeMax:127,precision:23} : {rangeMin:31,rangeMax:30,precision:0});
    }
    if (/^is(?!Enabled)/.test(name)) {
      const h = handles.get(args[0]);
      return !!h && h.generation===c.generation && !h.deleted && h.ctx === c && types[h.kind] === "WebGL"+name.slice(2)+(name==="isVertexArray"?"Object":"");
    }
    const n = new Array(21).fill(0);
    let text="", values=[], bytes, target;
    if ((name==="texImage2D" && args.length===6) || (name==="texSubImage2D" && args.length===7)) {
      const image=host.textureSource(args.pop());
      n[20]=image.bitmap?2:1;
      bytes=image.bytes;
      const [format,type]=args.splice(-2);
      args.push(image.w,image.h);
      if (name==="texImage2D") args.push(0);
      args.push(format,type);
    }
    n[16]=args.length;
    const clearList=/^clearBuffer.*v$/.test(name);
    const uniform=/^uniform(Matrix|[1234])/.test(name);
    const list = uniform || /^vertexAttribI?[1234]/.test(name) || clearList;
    const dataAt=clearList || name.startsWith("uniformMatrix") ? 2 : 1;
    const kind=expected[name] ?? (uniform ? [4] : null);
    if(kind) for(let i=0;i<kind.length;i++) if(kind[i] && args[i]!=null && handles.get(args[i])?.kind!==kind[i])
      throw new TypeError("Expected "+types[kind[i]]);
    const names = name==="transformFeedbackVaryings" || name==="getUniformIndices";
    for (let i=0;i<Math.min(12,args.length);i++) {
      const v=args[i], h=handles.get(v);
      if (h) {
        if(h.deleted && h.ctx===c && name.startsWith("delete")) return;
        if (h.ctx!==c || h.generation!==c.generation || h.deleted || i>3) return run(c,"invalidOperation",[]);
        if (i===3) n[19]=h.id; else n[12+i]=h.id;
        if (h.kind===4) n[15]=h.parent;
        if (name.startsWith("delete")) {
          h.deleted=true;
          c.objects.delete(h.kind+":"+h.id);
        }
      } else if (i===1 && (names || name==="getActiveUniforms")) {
        const length=v?.length;
        if (!Number.isSafeInteger(length) || length>16384 || length<0) throw new TypeError("Expected a bounded list");
        for (let j=0;j<length;j++) values.push(names?String(v[j]):Number(v[j]));
      } else if (name==="getBufferSubData" && i===2) {
        if (!ArrayBuffer.isView(v)) throw new TypeError("Expected destination view");
        target=span(v,args[3],args[4]);
        n[4]=target.byteLength;
        break;
      } else if (name==="readPixels" && i===6) {
        if (!ArrayBuffer.isView(v)) throw new TypeError("Expected a pixel view");
        target=span(v,args[7]);
        n[16]=target.length;
      } else if (typeof v==="string") text=v;
      else if (name.startsWith("uniformMatrix") && i===1) n[18]=+!!v;
      else if (list && i>=dataAt) {
        if (typeof v==="object" && v) {
          const offset=args[i+1]>>>0, count=args[i+2]>>>0 || v.length-offset;
          if (!Number.isSafeInteger(count) || count<0 || offset+count>v.length || count>16384)
            return run(c,"invalidValue",[]);
          for(let j=0;j<count;j++) values.push(Number(v[offset+j]));
          break;
        } else values.push(+v);
      } else if (v instanceof ArrayBuffer || ArrayBuffer.isView(v)) {
        if (v.byteLength>134217728) throw new RangeError("Buffer too large");
        const ranged=name==="bufferData" || name==="bufferSubData";
        const view=ranged?span(v,args[3],args[4]):span(v);
        bytes=view.buffer.slice(view.byteOffset,view.byteOffset+view.byteLength);
      } else {
        if (v && typeof v==="object") throw new TypeError("Unsupported WebGL argument");
        if (name==="bufferData" && i===1 || name.startsWith("texImage") && v===null) n[17]=1;
        n[i]=Number.isFinite(+v)?+v:0;
      }
    }
    // Only what draws may begin a new picture, and only on a canvas that somebody could see.
    const isSeen=(name[0]==="d" || name[0]==="c") && host.isNode(c.canvas) && host.isConnected(c.canvas);
    const r=host.glCall(c.hold.surface,name,n,text,values,bytes,isSeen);
    if (target) { if (r) target.set(new Uint8Array(r)); return; }
    if (!Array.isArray(r)) return r;
    const [tag,k,id,size]=r;
    if (tag===3) return record(11,{name:k,type:id,size});
    if (tag===4) return [k,id].filter(Boolean).map(i=>c.objects.get("2:"+i));
    if (tag===5) return new Uint32Array(k??[]);
    if (tag===6) return new Int32Array(k);
    if (tag===7) return new Float32Array(k);
    if (tag===8) return name==="getUniformIndices"?k.map(x=>x>>>0):k;
    if (!id || !types[k]) return null;
    const key=k+":"+id;
    if (tag===2) return c.objects.get(key)??null;
    const o=host.create(classes[types[k]].prototype);
    handles.set(o,{ctx:c,generation:c.generation,kind:k,id,parent:n[12]});
    if (k!==4) c.objects.set(key,o);
    return o;
  }
  for (const two of [false,true]) {
    const name=two?"WebGL2RenderingContext":"WebGLRenderingContext";
    const C={ [name]:class {
      constructor(){throw new TypeError("Illegal constructor");}
      get canvas(){return ctx.get(this).canvas;}
      get drawingBufferWidth(){return ctx.get(this).hold.w;}
      get drawingBufferHeight(){return ctx.get(this).hold.h;}
    }}[name];
    for (const [key,value] of constants.slice(0,two?undefined:297)) {
      Object.defineProperty(C.prototype,key,{value,enumerable:true});
      Object.defineProperty(C,key,{value,enumerable:true});
    }
    for (const key of methods.slice(0,two?undefined:137)) {
      if (key==="drawingBufferStorage") continue;
      C.prototype[key]=function(...args){return run(ctx.get(this),key,args);};
    }
    host.platform(C); classes[name]=C;
  }
  host.expose(classes);
  return (canvas,hold,surfaceOf,two,options) => {
    const attrs={alpha:options?.alpha!==false,depth:options?.depth!==false,stencil:!!options?.stencil,
      premultipliedAlpha:options?.premultipliedAlpha!==false,preserveDrawingBuffer:!!options?.preserveDrawingBuffer,antialias:false};
    const o=host.create(classes[two?"WebGL2RenderingContext":"WebGLRenderingContext"].prototype);
    const c={canvas,hold,options:attrs,objects:new Map(),extensions:new Map(),
      generation:0,supported:common.concat(two?["EXT_color_buffer_float"]:extensions.concat(Object.keys(extensionMethods)))};
    const surface=surfaceOf(hold);
    c.init=[+two,+attrs.alpha,+attrs.depth,+attrs.stencil,+attrs.premultipliedAlpha,+attrs.preserveDrawingBuffer];
    if (!surface || !host.glCall(surface,"init",c.init)) return null;
    c.surface=surface;
    ctx.set(o,c);
    return {context:o,resize(){
      const next=surfaceOf(hold);
      if (next && host.glCall(next,"resize",[],c.surface)) c.surface=next;
      else hold.surface=undefined;
    }};
  };
});
host.glContext=(...args)=>build()(...args);
})
